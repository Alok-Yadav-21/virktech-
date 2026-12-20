import { Router } from 'express'
import multer from 'multer'
import bcrypt from 'bcryptjs'
import { query, tx } from '../db.js'
import { protect, requireRole } from '../middleware/auth.js'
import { fail, wrap, str } from '../utils/validate.js'
import { pageOf, likeOf } from '../utils/paging.js'
import { FIELDS, autoMap, generatedRows } from '../utils/excelRules.js'
import { readSheet, sheetBuffer, templateBuffer } from '../utils/excelFile.js'
import { planImport, applyPlan, rollbackPlan } from '../utils/excelImport.js'

// Excel & Product Management (admin only). A file is uploaded, previewed (nothing written), then applied in one transaction.
// Products stay in the one products table; a file is only a way of changing it.
const router = Router()
router.use(protect, requireRole('admin'))

// Hosts cap request bodies (Vercel: about 4.5 MB), so the default limit is below that; raise UPLOAD_MB where the host allows.
const MAX_MB = Number(process.env.UPLOAD_MB) || 4
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 } })
const oneFile = (req, res, next) => upload.single('file')(req, res, (e) => {
  if (e?.code === 'LIMIT_FILE_SIZE') return next(fail(413, `The file is over ${MAX_MB} MB. Split it into smaller files.`))
  next(e)
})

const LOCK = 7001 // one import or rollback at a time, so two uploads cannot corrupt each other
const modeOf = (m) => (m === 'update' ? 'update' : 'new') // new = products already in the database are skipped
const idOf = (req) => { if (!Number.isInteger(+req.params.id)) throw fail(404, 'Not found'); return +req.params.id }
const download = (res, name, buf) => {
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' })
  res.send(Buffer.from(buf))
}
const mapOf = (m) => Object.fromEntries(Object.entries(m).filter(([k, i]) => FIELDS.some((f) => f.key === k) && Number.isInteger(i) && i >= 0))

const BASE = `SELECT b.id, b.file_name AS "fileName", b.status, b.created_at AS "createdAt", b.updated_at AS "updatedAt", b.applied_at AS "appliedAt",
  u.name AS "uploadedBy", a.name AS "appliedBy"`
const FROM = `FROM import_batches b JOIN users u ON u.id = b.uploaded_by LEFT JOIN users a ON a.id = b.applied_by`
const BATCH_LIST = `${BASE}, b.summary - 'samples' - 'newCategoryNames' AS summary ${FROM}`

async function detail(id) {
  const { rows } = await query(`${BASE}, b.summary, b.mapping, jsonb_array_length(b.errors) AS "errorCount" ${FROM} WHERE b.id = $1`, [id])
  if (!rows[0]) throw fail(404, 'Not found')
  rows[0].fields = FIELDS.map((f) => ({ key: f.key, label: f.label }))
  rows[0].canRollback = rows[0].status === 'applied' && !(await query(`SELECT 1 FROM import_batches WHERE status = 'applied' AND id > $1`, [id])).rowCount
  return rows[0]
}

// Read the stored file, plan it, and save the preview. Nothing in the product tables changes here.
async function replan(id, buf, name, mapping, parsed, mode = 'new', sheetName) {
  const sheet = parsed || await readSheet(buf, name, sheetName)
  const map = mapping ? mapOf(mapping) : autoMap(sheet.headers)
  const plan = await planImport({ query }, sheet.rows, map, mode === 'update' ? {} : { newOnly: true })
  await query('UPDATE import_batches SET mapping = $2, summary = $3, errors = $4, updated_at = now() WHERE id = $1',
    [id, JSON.stringify({ headers: sheet.headers, map, mode, sheet: sheet.sheet, sheets: sheet.sheets }), JSON.stringify(plan.summary), JSON.stringify(plan.errors)])
}

router.get('/template', wrap(async (req, res) => download(res, 'virktech-product-template.xlsx', await templateBuffer())))

// Same name, many barcodes: one sheet with `count` rows to fill in (barcodes optionally counted up from a start number).
// The categories at the bottom of a category's tree ("leaves"), each with the price and cost of a product already in it, so the
// screen can fetch them instead of asking again. A category with nothing under it is its own single leaf.
async function leavesOf(categoryId, q = '', limit = 300) {
  const args = [categoryId]
  let like = ''
  if (q) { args.push(likeOf(q)); like = `AND l.label ILIKE $${args.length}` }
  const { rows } = await query(
    `WITH RECURSIVE d AS (SELECT id, name::text AS label, parent_id FROM categories WHERE id = $1
       UNION ALL SELECT c.id, d.label || ' › ' || c.name, c.parent_id FROM categories c JOIN d ON c.parent_id = d.id),
     l AS (SELECT d.id, d.label FROM d WHERE NOT EXISTS (SELECT 1 FROM categories k WHERE k.parent_id = d.id))
     SELECT l.id, l.label, count(*) OVER() AS total,
       (SELECT p.price FROM products p WHERE p.category_id = l.id AND NOT p.removed ORDER BY p.id DESC LIMIT 1) AS price,
       (SELECT p.cost_price FROM products p WHERE p.category_id = l.id AND NOT p.removed ORDER BY p.id DESC LIMIT 1) AS "costPrice"
     FROM l WHERE true ${like} ORDER BY l.label LIMIT ${Math.min(limit, 5000)}`, args)
  return { total: rows[0]?.total ?? 0, rows: rows.map(({ total, ...r }) => r) }
}
const catIdOf = (v) => { if (!Number.isInteger(+v) || +v < 1) throw fail(400, 'Choose a category'); return +v }

router.get('/leaves', wrap(async (req, res) => res.json(await leavesOf(catIdOf(req.query.categoryId), String(req.query.q || '').slice(0, 100)))))

router.post('/generate', wrap(async (req, res) => {
  const name = str(req.body.name, { max: 200, label: 'Product name', required: true })
  const count = Number(req.body.count)
  if (!Number.isInteger(count) || count < 1 || count > 5000) throw fail(400, 'Number of items must be 1 to 5000')
  const num = (v, label) => { if (v === '' || v == null) return undefined; const n = Number(v); if (!(n >= 0)) throw fail(400, `${label} is not a valid price`); return n }
  const common = { name, count, brand: str(req.body.brand, { max: 100, label: 'Brand' }), price: num(req.body.price, 'Price'), costPrice: num(req.body.costPrice, 'Cost price') }
  let rows
  if (req.body.categoryId) {
    // One block of rows for every sub-category under the chosen category, so nobody types the categories again.
    const { rows: leaves } = await leavesOf(catIdOf(req.body.categoryId), '', 5000)
    if (leaves.length * count > 5000) throw fail(400, `That is ${leaves.length * count} rows. The most is 5000: lower the number per sub-category`)
    rows = leaves.flatMap((l) => generatedRows({ ...common, category: l.label, price: common.price ?? l.price ?? undefined, costPrice: common.costPrice ?? l.costPrice ?? undefined }))
  } else {
    rows = generatedRows({ ...common, category: str(req.body.category, { max: 400, label: 'Category' }), startBarcode: str(req.body.startBarcode, { max: 64, label: 'Start barcode' }) })
  }
  // Same column order as the template's first columns: name, barcode, sku, category, subcategory, price, cost, stock, brand
  download(res, 'virktech-bulk-products.xlsx', await sheetBuffer('Products', ['Product Name', 'Barcode', 'SKU / Product ID', 'Category', 'Subcategory', 'Selling Price', 'Cost Price', 'Stock Quantity', 'Brand'], rows))
}))

router.get('/overview', wrap(async (req, res) => {
  const one = async (sql) => (await query(sql)).rows[0]
  const [t, c, f, p] = await Promise.all([
    one('SELECT count(*)::int AS products, count(DISTINCT barcode)::int AS barcodes FROM products WHERE NOT removed'),
    one('SELECT count(*)::int AS categories, count(parent_id)::int AS subcategories FROM categories'),
    one(`SELECT count(*)::int AS files, count(*) FILTER (WHERE status = 'preview')::int AS pending FROM import_batches`),
    query(`WITH RECURSIVE t AS (SELECT id, id AS root FROM categories WHERE parent_id IS NULL
             UNION ALL SELECT c.id, t.root FROM categories c JOIN t ON c.parent_id = t.id)
           SELECT r.id, r.name, count(p.id)::int AS products FROM categories r JOIN t ON t.root = r.id
           LEFT JOIN products p ON p.category_id = t.id AND NOT p.removed GROUP BY r.id ORDER BY r.name`),
  ])
  const recent = (await query('SELECT id, name, barcode, price FROM products WHERE NOT removed ORDER BY id DESC LIMIT 6')).rows
  const last = (await query(`${BATCH_LIST} WHERE b.status IN ('applied', 'rolled_back') ORDER BY b.updated_at DESC LIMIT 1`)).rows[0] || null
  res.json({ ...t, ...c, ...f, byCategory: p.rows, recent, lastSync: last })
}))

// The searchable product table: ?q= name/barcode/SKU/brand, ?categoryId= (includes everything inside), ?limit=&offset=
router.get('/products', wrap(async (req, res) => {
  const { limit, offset } = pageOf(req, { def: 25, max: 100 })
  const args = []
  const conds = ['NOT p.removed']
  if (req.query.q) { args.push(likeOf(req.query.q)); conds.push(`(p.name ILIKE $${args.length} OR p.barcode ILIKE $${args.length} OR p.sku ILIKE $${args.length} OR p.brand ILIKE $${args.length})`) }
  if (req.query.categoryId) {
    if (!Number.isInteger(+req.query.categoryId)) throw fail(400, 'Bad category')
    args.push(+req.query.categoryId)
    conds.push(`p.category_id IN (WITH RECURSIVE d AS (SELECT id FROM categories WHERE id = $${args.length} UNION ALL SELECT c.id FROM categories c JOIN d ON c.parent_id = d.id) SELECT id FROM d)`)
  }
  if (req.query.min && req.query.max !== undefined && !(+req.query.min >= 0)) throw fail(400, 'Bad price')
  if (req.query.min) { args.push(+req.query.min); conds.push(`p.price >= $${args.length}`) }
  if (req.query.max) { args.push(+req.query.max); conds.push(`p.price <= $${args.length}`) }
  const w = conds.join(' AND ')
  const total = (await query(`SELECT count(*)::int AS n FROM products p WHERE ${w}`, args)).rows[0].n
  const { rows } = await query(
    `SELECT p.id, p.name, p.barcode, p.sku, p.brand, p.price, p.cost_price AS "costPrice", p.active, c.name AS category,
       COALESCE((SELECT sum(s.stock) FROM branch_stock s WHERE s.product_id = p.id), 0)::int AS stock
     FROM products p JOIN categories c ON c.id = p.category_id WHERE ${w} ORDER BY p.id DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, limit, offset])
  res.set('X-Total-Count', String(total)).json(rows)
}))

// Products typed in by hand: one name, category and price entered once, then only the barcodes differ. Each barcode becomes its own
// product. Barcodes already in the shop are skipped and reported, never added twice or changed.
async function addRows(list) { // list: [{ fields, code }]
  const rows = list.map(({ fields, code }) => FIELDS.map((f) => (f.key === 'action' ? 'add' : f.key === 'barcode' ? code : fields[f.key] ?? '')))
  const map = Object.fromEntries(FIELDS.map((f, i) => [f.key, i]))
  return tx(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock($1)', [LOCK])
    const plan = await planImport(db, rows, map)
    const added = []
    const skipped = []
    plan.items.forEach((it) => {
      if (it.action === 'add') added.push(it)
      else skipped.push({ barcode: list[it.row - 2].code, reason: it.action === 'duplicate' ? 'Already in the shop' : it.errors.join('; ') })
    })
    if (added.length) await applyPlan(db, { ...plan, items: added })
    return { added: added.map((it) => ({ id: it.id, barcode: it.rec.barcode })), skipped }
  })
}
const addMany = (template, codes) => addRows(codes.map((code) => ({ fields: template, code })))

router.post('/products', wrap(async (req, res) => {
  const result = await addMany(req.body || {}, [String((req.body || {}).barcode ?? '')])
  if (result.skipped[0]) throw fail(result.skipped[0].reason === 'Already in the shop' ? 409 : 400, result.skipped[0].reason === 'Already in the shop' ? 'A product with that barcode already exists' : result.skipped[0].reason)
  res.status(201).json({ id: result.added[0].id })
}))

// Same product name for many sub-categories: rows = [{ categoryId, barcodes, price?, costPrice? }]. The category comes from the id, so
// only the barcodes are typed. Barcodes already in the shop are skipped.
router.post('/products/grid', wrap(async (req, res) => {
  const { template = {}, rows = [] } = req.body || {}
  if (!Array.isArray(rows) || !rows.length) throw fail(400, 'Enter at least one barcode')
  const ids = [...new Set(rows.map((r) => catIdOf(r.categoryId)))]
  const labels = new Map((await query(
    `WITH RECURSIVE p AS (SELECT id, name::text AS label, parent_id FROM categories WHERE parent_id IS NULL
       UNION ALL SELECT c.id, p.label || ' › ' || c.name, c.parent_id FROM categories c JOIN p ON c.parent_id = p.id)
     SELECT id, label FROM p WHERE id = ANY($1)`, [ids])).rows.map((r) => [r.id, r.label]))
  const seen = new Set()
  const list = []
  for (const r of rows) {
    if (!labels.has(+r.categoryId)) throw fail(400, 'A category in the list does not exist')
    for (const code of (Array.isArray(r.barcodes) ? r.barcodes : []).map((c) => String(c).trim()).filter(Boolean)) {
      if (seen.has(code)) continue
      seen.add(code)
      list.push({ code, fields: { ...template, category: labels.get(+r.categoryId), ...(r.price !== '' && r.price != null ? { price: r.price } : {}), ...(r.costPrice !== '' && r.costPrice != null ? { costPrice: r.costPrice } : {}) } })
    }
  }
  if (!list.length) throw fail(400, 'Enter at least one barcode')
  if (list.length > 1000) throw fail(400, 'Add up to 1000 barcodes at a time')
  res.status(201).json(await addRows(list))
}))

router.post('/products/bulk', wrap(async (req, res) => {
  const codes = [...new Set((Array.isArray(req.body?.barcodes) ? req.body.barcodes : []).map((c) => String(c).trim()).filter(Boolean))]
  if (!codes.length) throw fail(400, 'Enter at least one barcode')
  if (codes.length > 1000) throw fail(400, 'Add up to 1000 barcodes at a time')
  res.status(201).json(await addMany(req.body.template || {}, codes))
}))

// Whole product database as a file in the template's layout, plus a second sheet with stock per branch.
router.get('/export', wrap(async (req, res) => {
  const { rows } = await query(
    `WITH RECURSIVE path AS (SELECT id, name::text AS label FROM categories WHERE parent_id IS NULL
       UNION ALL SELECT c.id, path.label || ' > ' || c.name FROM categories c JOIN path ON c.parent_id = path.id)
     SELECT p.name, p.barcode, p.sku, path.label AS category, p.price, p.was_price, p.cost_price, p.brand, p.condition, p.description, p.image, p.active
     FROM products p JOIN path ON path.id = p.category_id WHERE NOT p.removed ORDER BY p.id`)
  const heads = ['Product Name', 'Barcode', 'SKU / Product ID', 'Category', 'Selling Price', 'Was Price', 'Cost Price', 'Brand', 'Condition', 'Description', 'Product Image URL', 'Status', 'Action']
  const buf = await sheetBuffer('Products', heads, rows.map((r) => [r.name, r.barcode ?? '', r.sku ?? '', r.category, r.price, r.was_price ?? '', r.cost_price ?? '', r.brand ?? '', r.condition, r.description ?? '', r.image ?? '', r.active ? 'Active' : 'Hidden', '']))
  download(res, `virktech-products-${new Date().toISOString().slice(0, 10)}.xlsx`, buf)
}))

router.get('/batches', wrap(async (req, res) => {
  const { limit, offset } = pageOf(req, { def: 50, max: 200 })
  res.json((await query(`${BATCH_LIST} ORDER BY b.created_at DESC LIMIT $1 OFFSET $2`, [limit, offset])).rows)
}))

router.post('/batches', oneFile, wrap(async (req, res) => {
  if (!req.file) throw fail(400, 'Choose a file to upload')
  const name = req.file.originalname.replace(/[^\w .()-]/g, '_').slice(0, 150)
  const parsed = await readSheet(req.file.buffer, name) // refuse a bad file before anything is stored
  const { rows } = await query('INSERT INTO import_batches (file_name, file_data, uploaded_by) VALUES ($1, $2, $3) RETURNING id', [name, req.file.buffer, req.user.id])
  await replan(rows[0].id, req.file.buffer, name, null, parsed, modeOf(req.body.mode))
  res.status(201).json(await detail(rows[0].id))
}))

router.get('/batches/:id', wrap(async (req, res) => res.json(await detail(idOf(req)))))

const previewOnly = async (id) => {
  const { rows } = await query('SELECT file_name, file_data, status FROM import_batches WHERE id = $1', [id])
  if (!rows[0]) throw fail(404, 'Not found')
  if (rows[0].status !== 'preview') throw fail(409, 'This file was already applied. Upload it again as a new file.')
  return rows[0]
}

// Re-map columns by hand, then preview again.
router.put('/batches/:id/mapping', wrap(async (req, res) => {
  const id = idOf(req)
  const b = await previewOnly(id)
  const old = (await query('SELECT mapping FROM import_batches WHERE id = $1', [id])).rows[0].mapping
  if (req.body.mapping != null && typeof req.body.mapping !== 'object') throw fail(400, 'Bad mapping')
  await replan(id, b.file_data, b.file_name, req.body.sheet && req.body.sheet !== old.sheet ? null : (req.body.mapping || old.map), null, req.body.mode ? modeOf(req.body.mode) : old.mode, req.body.sheet || old.sheet)
  res.json(await detail(id))
}))

// Replace the file of a batch that is still only a preview.
router.post('/batches/:id/file', oneFile, wrap(async (req, res) => {
  const id = idOf(req)
  await previewOnly(id)
  if (!req.file) throw fail(400, 'Choose a file to upload')
  const name = req.file.originalname.replace(/[^\w .()-]/g, '_').slice(0, 150)
  const parsed = await readSheet(req.file.buffer, name)
  await query('UPDATE import_batches SET file_name = $2, file_data = $3 WHERE id = $1', [id, name, req.file.buffer])
  await replan(id, req.file.buffer, name, null, parsed, modeOf(req.body.mode))
  res.json(await detail(id))
}))

router.post('/batches/:id/apply', wrap(async (req, res) => {
  const id = idOf(req)
  const summary = await tx(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock($1)', [LOCK])
    const { rows } = await db.query('SELECT file_name, file_data, status, mapping FROM import_batches WHERE id = $1 FOR UPDATE', [id])
    const b = rows[0]
    if (!b) throw fail(404, 'Not found')
    if (b.status !== 'preview') throw fail(409, 'This file was already applied')
    // Re-planned now, against today's data, so a preview that went stale can never overwrite newer changes by mistake.
    const sheet = await readSheet(b.file_data, b.file_name, b.mapping.sheet)
    const plan = await planImport(db, sheet.rows, b.mapping.map, b.mapping.mode === 'update' ? {} : { newOnly: true })
    if (plan.summary.delete) {
      const given = req.body.password
      if (!given) throw fail(403, `This file deletes ${plan.summary.delete} product(s). Enter your password to confirm`)
      if (!(await bcrypt.compare(String(given), req.user.password))) throw fail(403, 'Wrong password, nothing was changed')
    }
    const undo = await applyPlan(db, plan)
    await db.query(`UPDATE import_batches SET status = 'applied', summary = $2, errors = $3, undo = $4, applied_by = $5, applied_at = now(), updated_at = now() WHERE id = $1`,
      [id, JSON.stringify(plan.summary), JSON.stringify(plan.errors), JSON.stringify(undo), req.user.id])
    return plan.summary
  })
  res.json({ ...(await detail(id)), applied: summary })
}))

router.post('/batches/:id/rollback', wrap(async (req, res) => {
  const id = idOf(req)
  await tx(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock($1)', [LOCK])
    const { rows } = await db.query('SELECT status, undo FROM import_batches WHERE id = $1 FOR UPDATE', [id])
    if (!rows[0]) throw fail(404, 'Not found')
    if (rows[0].status !== 'applied') throw fail(409, 'Only an applied import can be rolled back')
    const later = await db.query(`SELECT 1 FROM import_batches WHERE status = 'applied' AND id > $1`, [id])
    if (later.rowCount) throw fail(409, 'A newer import was applied after this one. Roll that one back first.')
    try { await rollbackPlan(db, rows[0].undo) } catch (e) {
      if (e.code === '23505') throw fail(409, 'Cannot roll back: a barcode or SKU it restores is now used by another product')
      throw e
    }
    await db.query(`UPDATE import_batches SET status = 'rolled_back', updated_at = now(), undo = NULL WHERE id = $1`, [id])
  })
  res.json(await detail(id))
}))

router.get('/batches/:id/file', wrap(async (req, res) => {
  const { rows } = await query('SELECT file_name, file_data FROM import_batches WHERE id = $1', [idOf(req)])
  if (!rows[0]) throw fail(404, 'Not found')
  const csv = /\.csv$/i.test(rows[0].file_name)
  res.set({ 'Content-Type': csv ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${rows[0].file_name}"`, 'Cache-Control': 'no-store' })
  res.send(rows[0].file_data)
}))

router.get('/batches/:id/errors', wrap(async (req, res) => {
  const { rows } = await query('SELECT file_name, errors FROM import_batches WHERE id = $1', [idOf(req)])
  if (!rows[0]) throw fail(404, 'Not found')
  const buf = await sheetBuffer('Problems', ['Row', 'Status', 'Problem', 'Product Name', 'Barcode', 'SKU / Product ID'], rows[0].errors.map((e) => [e.row, e.status, e.message, e.name, e.barcode, e.sku]))
  download(res, `problems-${rows[0].file_name.replace(/\.\w+$/, '')}.xlsx`, buf)
}))

// Removes the file and its history entry. The products it created stay (use Roll back first to undo them).
router.delete('/batches/:id', wrap(async (req, res) => {
  const { rowCount } = await query('DELETE FROM import_batches WHERE id = $1', [idOf(req)])
  if (!rowCount) throw fail(404, 'Not found')
  res.json({ ok: true })
}))

export default router

