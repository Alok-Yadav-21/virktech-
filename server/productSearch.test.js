import { test, expect, beforeAll, afterAll } from 'vitest'
import request from 'supertest'
import app from './app.js'
import pool from './db.js'

// The product forms suggest existing products as the name is typed: a paged, searched admin list.
const admin = request.agent(app)
beforeAll(async () => { expect((await admin.post('/api/auth/login').send({ email: 'admin@demo.com', password: 'Password123!' })).status).toBe(200) })
afterAll(async () => { await pool.end() })

test('admin can search products by name, paged; the list still works without paging; others cannot', async () => {
  const first = (await admin.get('/api/products?all=1')).body[0]
  const word = first.name.slice(0, 3)
  const r = await admin.get(`/api/products?all=1&limit=8&q=${encodeURIComponent(word)}`)
  expect(r.status).toBe(200)
  expect(r.body.length).toBeGreaterThan(0)
  expect(r.body.length).toBeLessThanOrEqual(8)
  expect(r.body.every((p) => `${p.name} ${p.brand} ${p.barcode}`.toLowerCase().includes(word.toLowerCase()))).toBe(true)
  expect(r.body[0]).toHaveProperty('price')
  expect(Number(r.headers['x-total-count'])).toBeGreaterThanOrEqual(r.body.length)
  expect((await request(app).get('/api/products?all=1&limit=8&q=a')).status, 'signed out').toBe(401)
})

test('the paged product list can be limited to one category', async () => {
  const all = (await admin.get('/api/products?all=1')).body
  const cat = all[0].categoryId
  const r = await admin.get(`/api/products?all=1&limit=100&categoryId=${cat}`)
  expect(r.status).toBe(200)
  expect(r.body.length).toBe(all.filter((p) => p.categoryId === cat).length)
  expect(r.body.every((p) => p.categoryId === cat)).toBe(true)
  expect((await admin.get('/api/products?all=1&limit=100&categoryId=abc')).status).toBe(400)
})
