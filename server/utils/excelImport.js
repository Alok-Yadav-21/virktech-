import { readRow, missingForNew, COLUMN } from './excelRules.js'

const CHUNK = 1000
const ERROR_CAP = 5000
const same = (a, b) => (a == null && b == null) || (a != null && b != null && String(a) === String(b))
const low = (s) => s.toLowerCase()

// Works out, without writing anything, what each spreadsheet row would do. `db` is the pool or a transaction client.
// Products are found by barcode or SKU only, so the same name with different barcodes always stays separate.
export async function planImport(db, rows, mapping, { newOnly = false } = {}) {
  const { rows: cats } = await db.query('SELECT id, name, parent_id FROM categories')
  const catId = new Map(cats.map((c) => [`${c.parent_id ?? 0}|${low(c.name)}`, c.id]))
  const { rows: brs } = await db.query('SELECT id, name, area FROM branches')
  const branchOf = new Map()
  // Several branches share a name ("Smart Phones Repair"); the area is the one that tells them apart, so it wins.
  for (const b of brs) if (!branchOf.has(low(b.name))) branchOf.set(low(b.name), b.id)
  for (const b of brs) branchOf.set(low(b.area), b.id)

  const toCreate = new Map() // 'parentKey|name' -> { key, name, parent }, parents always before children
  const resolve = (path) => {
    let parent = 0
    for (const name of path) {
      const k = `${parent}|${low(name)}`
      if (catId.has(k)) { parent = catId.get(k); continue }
      if (!toCreate.has(k)) toCreate.set(k, { key: k, name, parent })
      parent = k
    }
    return parent
  }

  const items = rows.map((cells, i) => {
    const { rec, errors } = readRow(cells, mapping)
    return rec ? { row: i + 2, rec, errors } : null
  }).filter(Boolean)

  const barcodes = [...new Set(items.map((x) => x.rec.barcode).filter(Boolean))]
  const skus = [...new Set(items.map((x) => x.rec.sku).filter(Boolean))]
  const existing = (await db.query(
    `SELECT id, name, brand, category_id, price, was_price, cost_price, condition, image, description, active, barcode, sku
     FROM products WHERE NOT removed AND (barcode = ANY($1) OR sku = ANY($2))`, [barcodes, skus])).rows
  const byBarcode = new Map(existing.filter((p) => p.barcode).map((p) => [p.barcode, p]))
  const bySku = new Map(existing.filter((p) => p.sku).map((p) => [p.sku, p]))
  const stockRows = existing.length
    ? (await db.query('SELECT branch_id, product_id, stock FROM branch_stock WHERE product_id = ANY($1)', [existing.map((p) => p.id)])).rows : []
  const oldStock = new Map(stockRows.map((s) => [`${s.branch_id}|${s.product_id}`, s.stock]))

  const seen = new Map() // identifier -> first row that used it
  for (const it of items) {
    const { rec } = it
    it.errors = [...it.errors]
    const stop = (msg, status = 'invalid') => { it.errors.push(msg); it.action = status }
    if (it.errors.length) { it.action = 'invalid'; continue }
    if (!rec.barcode && !rec.sku) {
      if (rec.action === 'update' || rec.action === 'delete') { stop('Needs a barcode or SKU to find the product'); continue }
      const miss = ['Barcode or SKU', ...missingForNew(rec)]
      stop(`Missing: ${miss.join(', ')}`); continue
    }

    const dup = [rec.barcode && `b:${rec.barcode}`, rec.sku && `s:${rec.sku}`].filter(Boolean).find((k) => seen.has(k))
    if (dup) { stop(`${dup.startsWith('b') ? 'Barcode' : 'SKU'} already used on row ${seen.get(dup)} of this file`, 'duplicate'); continue }
    for (const k of [rec.barcode && `b:${rec.barcode}`, rec.sku && `s:${rec.sku}`].filter(Boolean)) seen.set(k, it.row)

    const a = rec.barcode ? byBarcode.get(rec.barcode) : undefined
    const b = rec.sku ? bySku.get(rec.sku) : undefined
    if (a && b && a.id !== b.id) { stop('The barcode and the SKU belong to two different products'); continue }
    const found = a || b
    if (rec.stock !== undefined && !rec.branch) { stop('Stock quantity needs a Branch'); continue }
    if (rec.branch && !branchOf.has(low(rec.branch))) { stop(`Branch "${rec.branch}" does not exist`); continue }
    it.branchId = rec.branch ? branchOf.get(low(rec.branch)) : null

    if (rec.action === 'add' && found) { stop('Already exists (barcode or SKU is in use)', 'duplicate'); continue }
    if ((rec.action === 'update' || rec.action === 'delete') && !found) { stop('No product with that barcode or SKU to ' + rec.action); continue }

    // Add-only mode: a product that is already there is never added twice and never changed, it is just skipped.
    if (found && newOnly && !rec.action) { stop('Already in the database, skipped', 'duplicate'); continue }
    if (found && rec.action === 'delete') { it.action = 'delete'; it.id = found.id; it.old = { id: found.id, active: found.active, barcode: found.barcode, sku: found.sku }; continue }

    if (!found) {
      const miss = missingForNew(rec)
      if (miss.length) { stop(`New product is missing: ${miss.join(', ')}`); continue }
      it.action = 'add'; it.catKey = resolve(rec.path)
      continue
    }

    // update: only what the row provides, and only what differs
    it.id = found.id
    const set = {}
    for (const [k, col] of Object.entries(COLUMN)) if (rec[k] !== undefined && !same(rec[k], found[col])) set[k] = rec[k]
    if (rec.path) {
      const key = resolve(rec.path)
      if (typeof key === 'string' || key !== found.category_id) it.catKey = key
    }
    if (rec.stock !== undefined && oldStock.get(`${it.branchId}|${found.id}`) !== rec.stock) it.stockChange = true
    it.set = set
    it.old = found
    it.action = Object.keys(set).length || it.catKey !== undefined || it.stockChange ? 'update' : 'unchanged'
  }

  const summary = { rows: items.length, add: 0, update: 0, delete: 0, unchanged: 0, duplicate: 0, invalid: 0, newCategories: toCreate.size }
  for (const it of items) summary[it.action]++
  const errors = items.filter((x) => x.action === 'invalid' || x.action === 'duplicate').slice(0, ERROR_CAP)
    .map((x) => ({ row: x.row, status: x.action, message: x.errors.join('; '), name: x.rec.name || '', barcode: x.rec.barcode || '', sku: x.rec.sku || '' }))
  const sample = (a) => items.filter((x) => x.action === a).slice(0, 8).map((x) => ({ row: x.row, name: x.rec.name || x.old?.name || '', barcode: x.rec.barcode || '', sku: x.rec.sku || '', changes: x.set ? Object.keys(x.set) : [] }))
  // The most common reasons rows were refused, in plain words, with one example each.
  const why = new Map()
  for (const x of items) if (x.action === 'invalid' || x.action === 'duplicate') {
    const k = x.errors[0]
    const w = why.get(k) || { message: k, count: 0, example: { row: x.row, name: x.rec.name || '' } }
    w.count++; why.set(k, w)
  }
  summary.reasons = [...why.values()].sort((a, b) => b.count - a.count).slice(0, 6)
  summary.samples = { add: sample('add'), update: sample('update'), delete: sample('delete') }
  summary.newCategoryNames = [...toCreate.values()].slice(0, 20).map((c) => c.name)
  return { items, toCreate, summary, errors, oldStock }
}

const unn = (rows, types) => types.map((t, i) => rows.map((r) => r[i]))
const chunks = function* (arr) { for (let i = 0; i < arr.length; i += CHUNK) yield arr.slice(i, i + CHUNK) }

// Writes a plan inside the caller's transaction and returns what is needed to undo it.
export async function applyPlan(db, plan) {
  const { items, toCreate, oldStock } = plan
  const undo = { categories: [], created: [], updated: [], deleted: [], stock: [] }

  // New categories, parents first.
  const made = new Map()
  for (const c of toCreate.values()) {
    const parent = typeof c.parent === 'string' ? made.get(c.parent) : (c.parent || null)
    const { rows } = await db.query('INSERT INTO categories (name, parent_id) VALUES ($1, $2) RETURNING id', [c.name, parent])
    made.set(c.key, rows[0].id); undo.categories.push(rows[0].id)
  }
  const cat = (key) => (typeof key === 'string' ? made.get(key) : key)
  const stockOps = []

  const adds = items.filter((x) => x.action === 'add')
  for (const part of chunks(adds)) {
    const { rows: ids } = await db.query(`SELECT nextval(pg_get_serial_sequence('products', 'id'))::int AS id FROM generate_series(1, $1)`, [part.length])
    const data = part.map((x, i) => {
      const r = x.rec
      x.id = ids[i].id
      if (r.stock !== undefined) stockOps.push([x.branchId, x.id, r.stock])
      return [x.id, r.name, r.brand ?? null, cat(x.catKey), r.price, r.wasPrice ?? null, r.costPrice, r.condition ?? 'New', r.image ?? null, r.description ?? null, r.active ?? true, r.barcode ?? null, r.sku ?? null]
    })
    await db.query(
      `INSERT INTO products (id, name, brand, category_id, price, was_price, cost_price, condition, image, description, active, barcode, sku)
       SELECT * FROM unnest($1::int[], $2::text[], $3::text[], $4::int[], $5::numeric[], $6::numeric[], $7::numeric[], $8::text[], $9::text[], $10::text[], $11::bool[], $12::text[], $13::text[])`,
      unn(data, new Array(13).fill(0)))
    undo.created.push(...part.map((x) => x.id))
  }

  const ups = items.filter((x) => x.action === 'update')
  for (const part of chunks(ups)) {
    // Snapshot the whole editable row first, so a rollback can put it back exactly.
    const { rows: before } = await db.query(
      'SELECT id, name, brand, category_id, price, was_price, cost_price, condition, image, description, active, barcode, sku FROM products WHERE id = ANY($1)', [part.map((x) => x.id)])
    undo.updated.push(...before.map((b) => Object.values(b)))
    const data = part.map((x) => {
      const s = x.set
      if (x.rec.stock !== undefined && x.stockChange) stockOps.push([x.branchId, x.id, x.rec.stock])
      return [x.id, s.name ?? null, s.brand ?? null, x.catKey === undefined ? null : cat(x.catKey), s.price ?? null, s.wasPrice ?? null, s.costPrice ?? null, s.condition ?? null, s.image ?? null, s.description ?? null, s.active ?? null, s.barcode ?? null, s.sku ?? null]
    })
    await db.query(
      `UPDATE products p SET name = COALESCE(u.name, p.name), brand = COALESCE(u.brand, p.brand), category_id = COALESCE(u.category_id, p.category_id),
         price = COALESCE(u.price, p.price), was_price = COALESCE(u.was_price, p.was_price), cost_price = COALESCE(u.cost_price, p.cost_price),
         condition = COALESCE(u.condition, p.condition), image = COALESCE(u.image, p.image), description = COALESCE(u.description, p.description),
         active = COALESCE(u.active, p.active), barcode = COALESCE(u.barcode, p.barcode), sku = COALESCE(u.sku, p.sku)
       FROM unnest($1::int[], $2::text[], $3::text[], $4::int[], $5::numeric[], $6::numeric[], $7::numeric[], $8::text[], $9::text[], $10::text[], $11::bool[], $12::text[], $13::text[])
         AS u(id, name, brand, category_id, price, was_price, cost_price, condition, image, description, active, barcode, sku)
       WHERE p.id = u.id`, unn(data, new Array(13).fill(0)))
  }

  const dels = items.filter((x) => x.action === 'delete')
  for (const part of chunks(dels)) {
    undo.deleted.push(...part.map((x) => x.old))
    await db.query('UPDATE products SET active = false, removed = true, barcode = NULL, sku = NULL WHERE id = ANY($1)', [part.map((x) => x.id)])
  }

  for (const part of chunks(stockOps)) {
    for (const [b, p] of part) undo.stock.push([b, p, oldStock.get(`${b}|${p}`) ?? null])
    await db.query(
      `INSERT INTO branch_stock (branch_id, product_id, stock) SELECT * FROM unnest($1::int[], $2::int[], $3::int[])
       ON CONFLICT (branch_id, product_id) DO UPDATE SET stock = EXCLUDED.stock`, unn(part, [0, 0, 0]))
  }
  return undo
}

// Puts everything an apply changed back. Only ever called for the most recent applied import.
export async function rollbackPlan(db, undo) {
  for (const part of chunks(undo.stock)) {
    const had = part.filter((s) => s[2] !== null)
    if (had.length) await db.query(
      `INSERT INTO branch_stock (branch_id, product_id, stock) SELECT * FROM unnest($1::int[], $2::int[], $3::int[])
       ON CONFLICT (branch_id, product_id) DO UPDATE SET stock = EXCLUDED.stock`, unn(had, [0, 0, 0]))
    const none = part.filter((s) => s[2] === null)
    if (none.length) await db.query('DELETE FROM branch_stock s USING unnest($1::int[], $2::int[]) AS u(b, p) WHERE s.branch_id = u.b AND s.product_id = u.p', unn(none, [0, 0]))
  }
  for (const part of chunks(undo.updated)) {
    await db.query(
      `UPDATE products p SET name = u.name, brand = u.brand, category_id = u.category_id, price = u.price, was_price = u.was_price, cost_price = u.cost_price,
         condition = u.condition, image = u.image, description = u.description, active = u.active, barcode = u.barcode, sku = u.sku
       FROM unnest($1::int[], $2::text[], $3::text[], $4::int[], $5::numeric[], $6::numeric[], $7::numeric[], $8::text[], $9::text[], $10::text[], $11::bool[], $12::text[], $13::text[])
         AS u(id, name, brand, category_id, price, was_price, cost_price, condition, image, description, active, barcode, sku)
       WHERE p.id = u.id`, unn(part, new Array(13).fill(0)))
  }
  for (const part of chunks(undo.deleted)) {
    await db.query(
      `UPDATE products p SET removed = false, active = u.active, barcode = u.barcode, sku = u.sku
       FROM unnest($1::int[], $2::bool[], $3::text[], $4::text[]) AS u(id, active, barcode, sku) WHERE p.id = u.id`,
      unn(part.map((d) => [d.id, d.active, d.barcode, d.sku]), [0, 0, 0, 0]))
  }
  for (const part of chunks(undo.created)) {
    // A product that was already sold cannot be erased (its history refers to it), so it is only taken off the lists.
    await db.query('SAVEPOINT erase')
    try {
      await db.query('DELETE FROM branch_stock WHERE product_id = ANY($1)', [part])
      await db.query('DELETE FROM products WHERE id = ANY($1)', [part])
    } catch (e) {
      if (e.code !== '23503') throw e
      await db.query('ROLLBACK TO SAVEPOINT erase')
      await db.query('UPDATE products SET active = false, removed = true, barcode = NULL, sku = NULL WHERE id = ANY($1)', [part])
    }
  }
  for (let i = 0; i < 14 && undo.categories.length; i++) {
    const { rowCount } = await db.query(
      `DELETE FROM categories c WHERE c.id = ANY($1) AND NOT EXISTS (SELECT 1 FROM categories k WHERE k.parent_id = c.id)
         AND NOT EXISTS (SELECT 1 FROM products p WHERE p.category_id = c.id)`, [undo.categories])
    if (!rowCount) break
  }
}
