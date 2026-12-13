import { test, expect, beforeAll, afterAll } from 'vitest'
import request from 'supertest'
import app from './app.js'
import pool, { query } from './db.js'

// Vapes sit in the catalogue's groups; the groups list is in catalogue order and the admin list can open one.
const admin = request.agent(app)
let ids = []
beforeAll(async () => {
  expect((await admin.post('/api/auth/login').send({ email: 'admin@demo.com', password: 'Password123!' })).status).toBe(200)
  ids = (await query('SELECT id FROM vape_products WHERE active ORDER BY id LIMIT 3')).rows.map((r) => r.id)
  await query("UPDATE vape_products SET group_path = 'Zed > 5mg > Test', group_order = 2 WHERE id = ANY($1)", [ids.slice(0, 2)])
  await query("UPDATE vape_products SET group_path = 'Alpha > Test', group_order = 1 WHERE id = $1", [ids[2]])
})
afterAll(async () => {
  await query('UPDATE vape_products SET group_path = NULL, group_order = NULL WHERE id = ANY($1)', [ids])
  await pool.end()
})

test('groups are listed in catalogue order with counts, and one group can be opened', async () => {
  const groups = (await request(app).get('/api/vapes/products/groups')).body
  expect(groups.slice(0, 2)).toEqual([{ path: 'Alpha > Test', count: 1 }, { path: 'Zed > 5mg > Test', count: 2 }])
  const inside = await admin.get(`/api/vapes/products?all=1&limit=50&group=${encodeURIComponent('Zed > 5mg > Test')}`)
  expect(inside.body.map((p) => p.id).sort()).toEqual(ids.slice(0, 2).sort())
  const above = await admin.get('/api/vapes/products?all=1&limit=50&group=Zed')
  expect(above.body.map((p) => p.id).sort(), 'a higher level holds everything inside it').toEqual(ids.slice(0, 2).sort())
  const other = await admin.get('/api/vapes/products?all=1&limit=200&group=Other')
  expect(other.body.every((p) => p.group === null)).toBe(true)
})
