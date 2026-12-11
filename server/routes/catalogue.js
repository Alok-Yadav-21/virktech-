import { query } from '../db.js'
import crud from './crud.js'
import { byDistance } from '../utils/geo.js'
import { fail, wrap } from '../utils/validate.js'
import { protect, requireRole } from '../middleware/auth.js'
import { checkIp, clientIp } from '../utils/branchByIp.js'

// Any depth (Laptops > MacBook > MacBook Air ...). A category cannot sit under itself or under one of its own descendants.
// `label` is the full path ("Laptops › MacBook") that pickers show.
async function checkParent(req, res, next) {
  try {
    if (!('parentId' in req.body)) return next()
    if (req.body.parentId === '' || req.body.parentId == null) { req.body.parentId = null; return next() }
    const pid = Number(req.body.parentId)
    if (!Number.isInteger(pid) || !(await query('SELECT 1 FROM categories WHERE id = $1', [pid])).rowCount) throw fail(400, 'Choose a parent from the list')
    if (req.params.id) {
      if (+req.params.id === pid) throw fail(400, 'A category cannot be its own parent')
      const loop = await query(
        `WITH RECURSIVE up AS (SELECT id, parent_id FROM categories WHERE id = $1 UNION ALL SELECT c.id, c.parent_id FROM categories c JOIN up ON c.id = up.parent_id)
         SELECT 1 FROM up WHERE id = $2`, [pid, req.params.id])
      if (loop.rowCount) throw fail(400, 'A category cannot go under one of its own sub-categories')
    }
    req.body.parentId = pid
    next()
  } catch (e) { next(e) }
}

export const categories = crud({
  table: 'categories', fields: { name: 'name', parentId: 'parent_id' }, required: ['name'], order: 't.name',
  extra: `, (WITH RECURSIVE up AS (SELECT id, name, parent_id, 1 AS n FROM categories WHERE id = t.id
      UNION ALL SELECT c.id, c.name, c.parent_id, up.n + 1 FROM categories c JOIN up ON c.id = up.parent_id)
      SELECT string_agg(name, ' › ' ORDER BY n DESC) FROM up) AS label,
    (SELECT count(*)::int FROM products x WHERE x.category_id = t.id AND x.active) AS "productCount",
    (SELECT count(*)::int FROM categories k WHERE k.parent_id = t.id) AS "subCount"`,
  setup: (router) => { router.post('/', checkParent); router.put('/:id', checkParent) },
})

export const services = crud({
  table: 'services', required: ['title'], order: 't.id',
  fields: { title: 'title', description: 'description', icon: 'icon', basePrice: 'base_price', active: 'active' },
})

// Stock is per branch (see routes/stock.js); products only report the total across active branches.
export const products = crud({
  table: 'products', required: ['name', 'categoryId', 'price', 'costPrice'], order: 't.id', softDelete: true,
  filters: { categoryId: 't.category_id' }, // ?categoryId= on the paged list: the products inside one category
  search: ['t.name', 't.brand', 't.barcode'], // the name box's suggestions (?all=1&limit=&q=), admin only
  join: 'JOIN categories c ON c.id = t.category_id',
  extra: `, c.name AS category,
    COALESCE((SELECT sum(s.stock) FROM branch_stock s JOIN branches b ON b.id = s.branch_id AND b.active = true WHERE s.product_id = t.id), 0)::int AS "stockTotal"`,
  fields: {
    name: 'name', brand: 'brand', categoryId: 'category_id', price: 'price', wasPrice: 'was_price',
    condition: 'condition', image: 'image', description: 'description', active: 'active',
  },
  adminFields: { costPrice: 'cost_price', barcode: 'barcode' }, // cost_price: what the shop paid for stock that came in before deliveries were recorded; barcode: what the till scans
  // Which branches have it, so a customer knows where they can collect. Registered before /:id.
  setup: (router) => router.get('/:id/availability', wrap(async (req, res) => {
    if (!Number.isInteger(+req.params.id)) throw fail(404, 'Not found')
    const { rows } = await query(
      `SELECT b.id AS "branchId", b.area, COALESCE(s.stock, 0)::int AS stock
       FROM branches b LEFT JOIN branch_stock s ON s.branch_id = b.id AND s.product_id = $1
       WHERE b.active = true ORDER BY b.area`, [req.params.id])
    res.json(rows)
  })),
})

export const branches = crud({
  table: 'branches', required: ['name', 'area'], order: 't.id',
  fields: {
    name: 'name', area: 'area', address: 'address', postcode: 'postcode',
    lat: 'lat', lng: 'lng', phone: 'phone', active: 'active',
  },
  adminFields: { ip: 'ip' }, // the shop's public IP; staff sign-in uses it to find their branch
  // Must be registered before /:id. postcodes.io needs no API key.
  setup: (router) => {
    // An active branch cannot be deleted: switch it off first (Active = No), then delete.
    router.delete('/:id', protect, requireRole('admin'), async (req, res, next) => {
      try {
        const b = Number.isInteger(+req.params.id) ? (await query('SELECT active FROM branches WHERE id = $1', [req.params.id])).rows[0] : null
        if (b?.active) throw fail(409, 'This branch is active. Switch it off first (edit it and set Active to No), then delete it.')
        next()
      } catch (e) { next(e) }
    })
    router.use((req, res, next) => { try { if (req.body && 'ip' in req.body) req.body.ip = checkIp(req.body.ip); next() } catch (e) { next(e) } })
    // The address of the computer asking, for the "Use this computer's IP" button.
    router.get('/my-ip', protect, requireRole('admin'), (req, res) => res.json({ ip: clientIp(req) }))
    router.get('/nearest', wrap(async (req, res) => {
    const postcode = String(req.query.postcode || '').trim().slice(0, 12)
    if (!postcode) throw fail(400, 'postcode is required')
    let r
    try {
      r = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(postcode)}`, { signal: AbortSignal.timeout(5000) })
    } catch { throw fail(502, 'Postcode lookup unavailable, try again') }
    if (r.status === 404) throw fail(404, 'Postcode not found')
    if (!r.ok) throw fail(502, 'Postcode lookup unavailable, try again')
    const { latitude: lat, longitude: lng } = (await r.json()).result
    const { rows } = await query('SELECT id, name, area, address, postcode, lat, lng, phone FROM branches WHERE active = true')
    res.json({ origin: { lat, lng }, branches: byDistance(rows, { lat, lng }) })
    }))
  },
})
