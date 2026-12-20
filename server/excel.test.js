import { test, expect, beforeAll, afterAll } from 'vitest'
import request from 'supertest'
import ExcelJS from 'exceljs'
import app from './app.js'
import pool, { query } from './db.js'

// The Excel import: preview writes nothing, apply is one transaction, same name + different barcodes stay separate, rollback restores.
const admin = request.agent(app)
const staff = request.agent(app)
const PW = 'Password123!'
const clean = async () => {
  await query("DELETE FROM branch_stock WHERE product_id IN (SELECT id FROM products WHERE barcode LIKE 'XT%' OR sku LIKE 'XT%')")
  await query("DELETE FROM products WHERE barcode LIKE 'XT%' OR sku LIKE 'XT%' OR name LIKE 'XT %'")
  await query("DELETE FROM categories WHERE name LIKE 'XT Cat%'")
  await query('DELETE FROM import_batches')
}

async function xlsx(rows, headers = ['Product Name', 'Barcode', 'SKU / Product ID', 'Category', 'Selling Price', 'Cost Price', 'Stock Quantity', 'Branch', 'Action']) {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Products')
  ws.addRow(headers); rows.forEach((r) => ws.addRow(r))
  return Buffer.from(await wb.xlsx.writeBuffer())
}
const upload = (buf, name = 'test.xlsx', mode) => { const r = admin.post('/api/excel/batches'); if (mode) r.field('mode', mode); return r.attach('file', buf, name) }
const count = async () => (await query("SELECT count(*)::int AS n FROM products WHERE barcode LIKE 'XT%'")).rows[0].n

beforeAll(async () => {
  await clean()
  expect((await admin.post('/api/auth/login').send({ email: 'admin@demo.com', password: PW })).status).toBe(200)
})
afterAll(async () => { await clean(); await pool.end() })

test('only the admin can use the Excel routes', async () => {
  expect((await request(app).get('/api/excel/overview')).status).toBe(401)
  expect((await request(app).post('/api/excel/batches')).status).toBe(401)
  const pin = (await query("SELECT pin FROM users WHERE role = 'staff' AND active LIMIT 1")).rows[0].pin
  expect((await staff.post('/api/auth/pin-login').send({ pin, branchId: 1 })).status).toBeLessThan(300)
  expect((await staff.get('/api/excel/overview')).status).toBe(403)
  expect((await staff.get('/api/excel/export')).status).toBe(403)
})

test('bad files are refused: wrong type, fake xlsx, old xls', async () => {
  expect((await upload(Buffer.from('hello'), 'x.txt')).status).toBe(400)
  expect((await upload(Buffer.from('not a zip'), 'x.xlsx')).status).toBe(400)
  expect((await upload(Buffer.from('a'), 'x.xls')).body.message).toMatch(/xlsx/)
  expect((await admin.post('/api/excel/batches')).status).toBe(400)
})

test('preview writes nothing; apply adds same-named products with different barcodes as separate records', async () => {
  const before = await count()
  const buf = await xlsx([
    ['XT Cola', 'XT001', '', 'XT Cat A > XT Cat B', 1, 0.5, 10, 'Belvedere', ''],
    ['XT Cola', 'XT002', '', 'XT Cat A > XT Cat B', 1.2, 0.5, '', '', ''],
    ['XT Cola', 'XT003', 'XTSKU3', 'XT Cat A', 1.5, 0.6, '', '', ''],
    ['XT Cola', 'XT001', '', 'XT Cat A', 9, 1, '', '', ''], // same barcode twice in the file
    ['', 'XT004', '', 'XT Cat A', 1, 1, '', '', ''], // no name
    ['XT Bad', 'XT005', '', 'XT Cat A', 'abc', 1, '', '', ''], // bad price
    ['XT NoId', '', '', 'XT Cat A', 1, 1, '', '', ''], // no barcode or SKU
  ])
  const up = await upload(buf)
  expect(up.status).toBe(201)
  expect(up.body.summary).toMatchObject({ rows: 7, add: 3, duplicate: 1, invalid: 3, newCategories: 2 })
  expect(await count(), 'preview wrote nothing').toBe(before)
  expect((await query("SELECT count(*)::int AS n FROM categories WHERE name LIKE 'XT Cat%'")).rows[0].n).toBe(0)

  const errs = await admin.get(`/api/excel/batches/${up.body.id}/errors`)
  expect(errs.status).toBe(200)
  expect(errs.headers['content-type']).toMatch(/spreadsheetml/)

  const done = await admin.post(`/api/excel/batches/${up.body.id}/apply`).send({})
  expect(done.status).toBe(200)
  expect(done.body.status).toBe('applied')
  expect(await count()).toBe(before + 3)
  const cola = (await query("SELECT barcode, price FROM products WHERE name = 'XT Cola' ORDER BY barcode")).rows
  expect(cola.map((r) => r.barcode)).toEqual(['XT001', 'XT002', 'XT003'])
  expect((await query("SELECT s.stock FROM branch_stock s JOIN products p ON p.id = s.product_id WHERE p.barcode = 'XT001'")).rows[0].stock).toBe(10)
  expect((await admin.post(`/api/excel/batches/${up.body.id}/apply`).send({})).status, 'cannot apply twice').toBe(409)
})

test('a second file adds to the same database and updates by barcode without duplicating', async () => {
  const before = await count()
  const up = await upload(await xlsx([
    ['XT Cola', 'XT001', '', '', 2.5, '', 4, 'Belvedere', ''], // price + stock change
    ['XT Cola', 'XT002', '', '', 1.2, '', '', '', ''], // nothing changed
    ['XT Fanta', 'XT010', '', 'XT Cat A', 1, 0.4, '', '', ''], // new
  ]), 'test.xlsx', 'update')
  expect(up.body.summary).toMatchObject({ add: 1, update: 1, unchanged: 1 })
  expect((await admin.post(`/api/excel/batches/${up.body.id}/apply`).send({})).status).toBe(200)
  expect(await count()).toBe(before + 1)
  const p = (await query("SELECT price FROM products WHERE barcode = 'XT001'")).rows[0]
  expect(p.price).toBe(2.5)

  // roll back only the latest import: price goes back, Fanta goes away
  const rb = await admin.post(`/api/excel/batches/${up.body.id}/rollback`)
  expect(rb.status).toBe(200)
  expect(rb.body.status).toBe('rolled_back')
  expect((await query("SELECT price FROM products WHERE barcode = 'XT001'")).rows[0].price).toBe(1)
  expect((await query("SELECT stock FROM branch_stock s JOIN products p ON p.id = s.product_id WHERE p.barcode = 'XT001'")).rows[0].stock).toBe(10)
  expect(await count()).toBe(before)
})

test('only the newest applied import can be rolled back', async () => {
  const list = (await admin.get('/api/excel/batches')).body
  const first = list.filter((b) => b.status === 'applied').pop()
  const second = await upload(await xlsx([['XT Two', 'XT020', '', 'XT Cat A', 1, 1, '', '', '']]))
  await admin.post(`/api/excel/batches/${second.body.id}/apply`).send({})
  expect((await admin.post(`/api/excel/batches/${first.id}/rollback`)).status).toBe(409)
  expect((await admin.post(`/api/excel/batches/${second.body.id}/rollback`)).status).toBe(200)
})

test('deleting through Excel needs the password and can be rolled back', async () => {
  const up = await upload(await xlsx([['', 'XT002', '', '', '', '', '', '', 'delete']]))
  expect(up.body.summary.delete).toBe(1)
  expect((await admin.post(`/api/excel/batches/${up.body.id}/apply`).send({})).status).toBe(403)
  expect((await admin.post(`/api/excel/batches/${up.body.id}/apply`).send({ password: 'wrong' })).status).toBe(403)
  expect((await query("SELECT removed FROM products WHERE barcode = 'XT002'")).rows.length, 'still there').toBe(1)
  expect((await admin.post(`/api/excel/batches/${up.body.id}/apply`).send({ password: PW })).status).toBe(200)
  expect((await query("SELECT count(*)::int AS n FROM products WHERE name = 'XT Cola' AND NOT removed")).rows[0].n).toBe(2)
  expect((await admin.post(`/api/excel/batches/${up.body.id}/rollback`)).status).toBe(200)
  expect((await query("SELECT count(*)::int AS n FROM products WHERE barcode = 'XT002' AND NOT removed")).rows[0].n).toBe(1)
})

test('columns can be re-mapped by hand', async () => {
  const buf = await xlsx([['XT Mapped', 'XT030', 'XT Cat A', 3, 1]], ['Thing', 'Code', 'Where', 'Money', 'Paid'])
  const up = await upload(buf)
  expect(up.body.summary.add, 'unknown headings: nothing recognised').toBe(0)
  const map = { name: 0, barcode: 1, category: 2, price: 3, costPrice: 4 }
  const re = await admin.put(`/api/excel/batches/${up.body.id}/mapping`).send({ mapping: map })
  expect(re.body.summary.add).toBe(1)
})

test('overview, product table, template, export and bulk generator work', async () => {
  const o = await admin.get('/api/excel/overview')
  expect(o.status).toBe(200)
  expect(o.body.products).toBeGreaterThan(0)
  expect(Array.isArray(o.body.byCategory)).toBe(true)
  const t = await admin.get('/api/excel/products?q=XT%20Cola&limit=10')
  expect(t.status).toBe(200)
  expect(Number(t.headers['x-total-count'])).toBeGreaterThanOrEqual(2)
  for (const p of ['template', 'export']) expect((await admin.get(`/api/excel/${p}`)).headers['content-type']).toMatch(/spreadsheetml/)
  const g = await admin.post('/api/excel/generate').send({ name: 'Coca Cola', category: 'Drinks', count: 100 }).buffer().parse((res, cb) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))) })
  expect(g.status).toBe(200)
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(g.body)
  expect(wb.worksheets[0].actualRowCount).toBe(101)
  expect((await admin.post('/api/excel/generate').send({ name: 'x', count: 0 })).status).toBe(400)
})

test('a file can be downloaded again and its history entry deleted with the password', async () => {
  const id = (await admin.get('/api/excel/batches')).body[0].id
  expect((await admin.get(`/api/excel/batches/${id}/file`)).status).toBe(200)
  expect((await admin.delete(`/api/excel/batches/${id}`)).status, 'no password').toBe(403)
  expect((await admin.delete(`/api/excel/batches/${id}`).set('x-admin-password', PW)).status).toBe(200)
})

test('add-only mode (the default) skips products already in the database and never changes them', async () => {
  const rows = [['XT Cola', 'XT001', '', 'XT Cat A', 99, 1, '', '', ''], ['XT Brand New', 'XT040', '', 'XT Cat A', 1, 1, '', '', '']]
  const up = await upload(await xlsx(rows))
  expect(up.body.summary).toMatchObject({ add: 1, update: 0, duplicate: 1 })
  expect((await admin.post(`/api/excel/batches/${up.body.id}/apply`).send({})).status).toBe(200)
  expect((await query("SELECT price FROM products WHERE barcode = 'XT001'")).rows[0].price, 'old product untouched').toBe(1)
  expect((await query("SELECT count(*)::int AS n FROM products WHERE barcode = 'XT040'")).rows[0].n).toBe(1)
  const again = await upload(await xlsx(rows))
  expect(again.body.summary, 'uploading the same file again adds nothing').toMatchObject({ add: 0, duplicate: 2 })
  const sw = await admin.put(`/api/excel/batches/${again.body.id}/mapping`).send({ mode: 'update' })
  expect(sw.body.summary.update, 'switching to update mode').toBe(1)
})

test('a product can be added by hand, and a barcode already in use is refused', async () => {
  const body = { name: 'XT Manual', barcode: 'XT050', category: 'XT Cat A > XT Cat M', price: 5, costPrice: 2, stock: 3, branch: 'Belvedere' }
  const ok = await admin.post('/api/excel/products').send(body)
  expect(ok.status).toBe(201)
  expect((await query("SELECT s.stock FROM branch_stock s WHERE s.product_id = $1", [ok.body.id])).rows[0].stock).toBe(3)
  expect((await admin.post('/api/excel/products').send(body)).status).toBe(409)
  expect((await admin.post('/api/excel/products').send({ ...body, barcode: 'XT051', price: 'abc' })).status).toBe(400)
  expect((await admin.post('/api/excel/products').send({ name: 'XT NoCode', category: 'XT Cat A', price: 1, costPrice: 1 })).status, 'needs a barcode or SKU').toBe(400)
  expect((await request(app).post('/api/excel/products').send(body)).status).toBe(401)
})

test('one name entered once, then only barcodes: each becomes its own product, existing barcodes are skipped', async () => {
  const template = { name: 'XT Bulk Cola', category: 'XT Cat A > XT Cat M', price: 1.5, costPrice: 0.8, stock: 1, branch: 'Belvedere' }
  const r = await admin.post('/api/excel/products/bulk').send({ template, barcodes: ['XT060', 'XT061', 'XT062', 'XT061', ' XT050 '] })
  expect(r.status).toBe(201)
  expect(r.body.added.map((a) => a.barcode)).toEqual(['XT060', 'XT061', 'XT062'])
  expect(r.body.skipped).toEqual([{ barcode: 'XT050', reason: 'Already in the shop' }])
  const rows = (await query("SELECT name, barcode, price FROM products WHERE name = 'XT Bulk Cola' ORDER BY barcode")).rows
  expect(rows.length).toBe(3)
  expect(rows.every((p) => p.price === 1.5)).toBe(true)
  expect((await admin.post('/api/excel/products/bulk').send({ template, barcodes: ['XT060'] })).body.added, 'again adds nothing').toEqual([])
  expect((await admin.post('/api/excel/products/bulk').send({ template, barcodes: [] })).status).toBe(400)
  expect((await admin.post('/api/excel/products/bulk').send({ template: { ...template, price: '' }, barcodes: ['XT063'] })).body.skipped[0].reason).toMatch(/Selling price/)
})

test('pick a category once: its sub-categories and prices are fetched and only barcodes are entered', async () => {
  const top = (await query("SELECT id FROM categories WHERE name = 'XT Cat A' AND parent_id IS NULL")).rows[0].id
  const a = (await query("INSERT INTO categories (name, parent_id) VALUES ('XT Cat Sub1', $1) RETURNING id", [top])).rows[0].id
  const b = (await query("INSERT INTO categories (name, parent_id) VALUES ('XT Cat Sub2', $1) RETURNING id", [top])).rows[0].id
  const leaves = await admin.get(`/api/excel/leaves?categoryId=${top}`)
  expect(leaves.status).toBe(200)
  const names = leaves.body.rows.map((l) => l.label)
  expect(names).toContain('XT Cat A › XT Cat Sub1')
  expect(names, 'a category with children is not itself a leaf').not.toContain('XT Cat A')
  expect((await admin.get(`/api/excel/leaves?categoryId=${a}`)).body.rows.map((l) => l.id), 'a leaf is its own single row').toEqual([a])
  expect((await admin.get('/api/excel/leaves')).status).toBe(400)

  const r = await admin.post('/api/excel/products/grid').send({
    template: { name: 'XT Grid Case', price: 4, costPrice: 1 },
    rows: [{ categoryId: a, barcodes: ['XT070', 'XT071'] }, { categoryId: b, barcodes: ['XT072'], price: 6 }, { categoryId: b, barcodes: [] }],
  })
  expect(r.status).toBe(201)
  expect(r.body.added.length).toBe(3)
  const got = (await query("SELECT p.barcode, p.price, c.name AS cat FROM products p JOIN categories c ON c.id = p.category_id WHERE p.name = 'XT Grid Case' ORDER BY p.barcode")).rows
  expect(got.map((g) => [g.barcode, g.price, g.cat])).toEqual([['XT070', 4, 'XT Cat Sub1'], ['XT071', 4, 'XT Cat Sub1'], ['XT072', 6, 'XT Cat Sub2']])
  const again = await admin.post('/api/excel/products/grid').send({ template: { name: 'XT Grid Case', price: 4, costPrice: 1 }, rows: [{ categoryId: a, barcodes: ['XT070'] }] })
  expect(again.body.skipped).toEqual([{ barcode: 'XT070', reason: 'Already in the shop' }])
  expect((await admin.post('/api/excel/products/grid').send({ template: {}, rows: [{ categoryId: 999999, barcodes: ['XT073'] }] })).status).toBe(400)

  const sheet = await admin.post('/api/excel/generate').send({ name: 'XT Grid Case', count: 2, categoryId: top, price: 4, costPrice: 1 })
    .buffer().parse((res, cb) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))) })
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(sheet.body)
  expect(wb.worksheets[0].actualRowCount, 'header + 2 rows for each of the leaf sub-categories').toBeGreaterThanOrEqual(1 + 2 * 2)
})

test('the downloaded problems list is refused with a plain message if uploaded again', async () => {
  const buf = await xlsx([[2, 'invalid', 'Missing: Barcode or SKU', 'Thing', '', '']], ['Row', 'Status', 'Problem', 'Product Name', 'Barcode', 'SKU / Product ID'])
  const r = await upload(buf)
  expect(r.status).toBe(400)
  expect(r.body.message).toMatch(/list of problems/)
})
