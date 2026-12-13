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

test('a deleted product leaves every admin list and frees its barcode, but its record stays', async () => {
  const categoryId = (await admin.get('/api/products?all=1')).body[0].categoryId
  const body = { name: 'Test Remove Me', categoryId, price: 5, costPrice: 2, barcode: 'TEST-REMOVE-1' }
  const made = (await admin.post('/api/products').send(body)).body
  expect((await admin.delete(`/api/products/${made.id}`).set('x-admin-password', 'Password123!')).status).toBe(200)
  expect((await admin.get('/api/products?all=1')).body.some((p) => p.id === made.id)).toBe(false)
  expect((await admin.get('/api/products?all=1&limit=20&q=Test%20Remove%20Me')).body).toEqual([])
  expect((await pool.query('SELECT removed, active, barcode FROM products WHERE id = $1', [made.id])).rows[0]).toEqual({ removed: true, active: false, barcode: null })
  const again = await admin.post('/api/products').send(body)
  expect(again.status, 'the barcode is free again').toBe(201)
  await pool.query('DELETE FROM products WHERE id = ANY($1)', [[made.id, again.body.id]])
})
