import { test, expect, beforeAll, afterAll } from 'vitest'
import request from 'supertest'
import app from './app.js'
import pool, { query } from './db.js'

// Categories nest to any depth; a category cannot go under itself or its own descendants.
const admin = request.agent(app)
const clean = () => query("DELETE FROM categories WHERE name LIKE 'Test Cat %'")

beforeAll(async () => {
  await clean()
  expect((await admin.post('/api/auth/login').send({ email: 'admin@demo.com', password: 'Password123!' })).status).toBe(200)
})
afterAll(async () => { await clean(); await pool.end() })

test('sub-categories nest to any depth and show as "Parent › Child"', async () => {
  const main = (await admin.post('/api/categories').send({ name: 'Test Cat Main' })).body
  expect(main.parentId).toBeNull()
  const child = await admin.post('/api/categories').send({ name: 'Test Cat Child', parentId: main.id })
  expect(child.status).toBe(201)
  expect(child.body.parentId).toBe(main.id)
  expect(child.body.label).toBe('Test Cat Main › Test Cat Child')

  const grand = await admin.post('/api/categories').send({ name: 'Test Cat Grand', parentId: child.body.id })
  expect(grand.status, 'third level is fine').toBe(201)
  expect(grand.body.label).toBe('Test Cat Main › Test Cat Child › Test Cat Grand')
  expect((await admin.put(`/api/categories/${main.id}`).send({ parentId: grand.body.id })).status, 'under its own grandchild').toBe(400)
  expect((await admin.put(`/api/categories/${main.id}`).send({ parentId: main.id })).status, 'own parent').toBe(400)
  expect((await admin.put(`/api/categories/${main.id}`).send({ parentId: child.body.id })).status, 'under its own child').toBe(400)
  expect((await admin.post('/api/categories').send({ name: 'Test Cat Bad', parentId: 999999 })).status, 'no such parent').toBe(400)
  expect((await admin.delete(`/api/categories/${main.id}`).set('x-admin-password', 'Password123!')).status, 'parent still has a child').toBeGreaterThanOrEqual(400)

  const other = (await admin.post('/api/categories').send({ name: 'Test Cat Other' })).body
  expect((await admin.put(`/api/categories/${other.id}`).send({ parentId: main.id })).status, 'a main can move under another').toBe(200)
  expect((await admin.put(`/api/categories/${other.id}`).send({ parentId: '' })).body.parentId, 'and back to main').toBeNull()
  expect((await admin.delete(`/api/categories/${grand.body.id}`).set('x-admin-password', 'Password123!')).status).toBe(200)
  expect((await admin.delete(`/api/categories/${child.body.id}`).set('x-admin-password', 'Password123!')).status).toBe(200)
  expect((await admin.delete(`/api/categories/${main.id}`).set('x-admin-password', 'Password123!')).status).toBe(200)
})

test('only an admin can change categories; anyone can read them', async () => {
  expect((await request(app).get('/api/categories')).status).toBe(200)
  expect((await request(app).post('/api/categories').send({ name: 'Test Cat Nope' })).status).toBe(401)
})

test('an active branch cannot be deleted; an inactive one can', async () => {
  const b = (await admin.post('/api/branches').send({ name: 'Test Cat Branch', area: 'Test Cat Area', active: true })).body
  const r = await admin.delete(`/api/branches/${b.id}`).set('x-admin-password', 'Password123!')
  expect(r.status).toBe(409)
  expect((await admin.get(`/api/branches/${b.id}`)).status, 'still there').toBe(200)
  expect((await admin.put(`/api/branches/${b.id}`).send({ active: false })).status).toBe(200)
  const d = await admin.delete(`/api/branches/${b.id}`).set('x-admin-password', 'Password123!'); expect(d.status, JSON.stringify(d.body)).toBe(200)
})

test('a name may repeat under different parents, but not among siblings', async () => {
  const make = (name, parentId) => admin.post('/api/categories').send({ name, parentId })
  const a = (await make('Test Cat A')).body
  const b = (await make('Test Cat B')).body
  expect((await make('Test Cat Apple', a.id)).status).toBe(201)
  expect((await make('Test Cat Apple', b.id)).status, 'same name, other parent').toBe(201)
  expect((await make('test cat apple', a.id)).status, 'same name, same parent').toBe(409)
})
