import { readFileSync } from 'node:fs'
import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fakeS3 } from './modelsFakes'
import { createModelsHandler } from './modelsHandler'
import { bindStore, deleteModel, getOwned, insertPending, listModels, listPendingOlderThan, markFailed, markReady, updateModel } from './modelsStore'
import { deleteUserModels } from './deleteUserModels'

// Needs a local throwaway Postgres (same variable as the auth integration tests). The 5-model limit and the
// update guards are database rules, so the race and the final-status checks only mean something here.
const url = process.env.AUTH_TEST_DATABASE_URL
const RUN = Math.random().toString(36).slice(2, 10)
const BASE = 'http://localhost:5173'
const user = (n: string) => `modelstest-${RUN}-${n}`
const uuid = () => crypto.randomUUID()
const mk = (userId: string, extra: Partial<{ name: string; extension: string; sizeBytes: number }> = {}) => ({
  userId,
  id: uuid(),
  name: 'm',
  extension: '.stl',
  sizeBytes: 100,
  unit: 'mm',
  ...extra,
})

describe.skipIf(!url)('saved models against Postgres', () => {
  let pool: Pool
  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 6 })
    const have = await pool.query(`select to_regclass('models') as t`)
    if (have.rows[0].t === null) {
      await pool.query(readFileSync(new URL('../../db/migrations/0001_models.sql', import.meta.url), 'utf8'))
    }
  })
  afterAll(async () => {
    await pool.query('delete from models where user_id like $1', [`modelstest-${RUN}-%`])
    await pool.end()
  })

  it('inserts up to 5 and answers limit on the 6th, counting pending rows', async () => {
    const u = user('limit')
    for (let i = 0; i < 5; i++) {
      expect((await insertPending(pool, mk(u))).ok).toBe(true)
    }
    expect(await insertPending(pool, mk(u))).toEqual({ ok: false, reason: 'limit' })
    expect(await listModels(pool, u)).toHaveLength(5)
    expect((await insertPending(pool, mk(user('other')))).ok).toBe(true)
  })

  it('frees a slot when a row is deleted', async () => {
    const u = user('free')
    const rows = []
    for (let i = 0; i < 5; i++) {
      const r = await insertPending(pool, mk(u))
      if (r.ok) rows.push(r.model)
    }
    expect(await deleteModel(pool, u, rows[0]!.id)).toBe(true)
    expect((await insertPending(pool, mk(u))).ok).toBe(true)
  })

  it('two simultaneous creates for the 5th slot: exactly one wins, repeated', async () => {
    for (let round = 0; round < 10; round++) {
      const u = user('race' + round)
      for (let i = 0; i < 4; i++) {
        await insertPending(pool, mk(u))
      }
      const results = await Promise.all([insertPending(pool, mk(u)), insertPending(pool, mk(u))])
      expect(results.filter((r) => r.ok)).toHaveLength(1)
      expect(results.filter((r) => !r.ok && r.reason === 'limit')).toHaveLength(1)
      expect(await listModels(pool, u)).toHaveLength(5)
    }
  })

  it('two simultaneous POST /api/models for the 5th slot: one 201, one 409, and no stray upload', async () => {
    const u = user('httprace')
    const s3 = fakeS3()
    const handler = createModelsHandler({
      baseUrl: BASE,
      getUserId: async () => u,
      store: bindStore(pool),
      s3: s3.s3,
      allow: async () => true,
    })
    for (let i = 0; i < 4; i++) {
      await insertPending(pool, mk(u))
    }
    const post = () =>
      handler(
        new Request(BASE + '/api/models', {
          method: 'POST',
          headers: { origin: BASE, 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'x', extension: '.stl', sizeBytes: 10, unit: 'mm' }),
        }),
      )
    const statuses = (await Promise.all([post(), post()])).map((r) => r.status).sort()
    expect(statuses).toEqual([201, 409])
    expect(s3.ops('presignPost')).toHaveLength(1)
  })

  it('getOwned is null for another user and for an unknown id', async () => {
    const a = user('own-a')
    const r = await insertPending(pool, mk(a))
    const id = r.ok ? r.model.id : ''
    expect((await getOwned(pool, a, id))?.id).toBe(id)
    expect(await getOwned(pool, user('own-b'), id)).toBeNull()
    expect(await getOwned(pool, a, uuid())).toBeNull()
  })

  it('stores bigint size as a number and the server-built key', async () => {
    const u = user('shape')
    const input = mk(u, { sizeBytes: 20 * 1024 * 1024 })
    const r = await insertPending(pool, input)
    expect(r.ok && r.model.sizeBytes).toBe(20 * 1024 * 1024)
    expect(r.ok && r.model.storageKey).toBe(`users/${u}/${input.id}.stl`)
    expect(r.ok && r.model.status).toBe('pending')
  })

  it('markReady works once, only by the owner, only while pending', async () => {
    const a = user('ready-a')
    const r = await insertPending(pool, mk(a))
    const id = r.ok ? r.model.id : ''
    expect(await markReady(pool, user('ready-b'), id)).toBeNull()
    const ready = await markReady(pool, a, id)
    expect(ready?.status).toBe('ready')
    expect(ready?.uploadedAt).toBeInstanceOf(Date)
    expect(await markReady(pool, a, id)).toBeNull()
    expect(await markFailed(pool, a, id)).toBeNull()
    expect((await getOwned(pool, a, id))?.status).toBe('ready')
  })

  it('a failed row stays failed', async () => {
    const a = user('failed')
    const r = await insertPending(pool, mk(a))
    const id = r.ok ? r.model.id : ''
    expect((await markFailed(pool, a, id))?.status).toBe('failed')
    expect(await markReady(pool, a, id)).toBeNull()
  })

  it('two concurrent markReady calls: exactly one gets the row', async () => {
    const a = user('ready-race')
    const r = await insertPending(pool, mk(a))
    const id = r.ok ? r.model.id : ''
    const out = await Promise.all([markReady(pool, a, id), markReady(pool, a, id)])
    expect(out.filter((x) => x !== null)).toHaveLength(1)
  })

  it('updateModel changes name and unit for the owner only', async () => {
    const a = user('upd-a')
    const r = await insertPending(pool, mk(a))
    const id = r.ok ? r.model.id : ''
    expect(await updateModel(pool, user('upd-b'), id, { name: 'hijack' })).toBeNull()
    const u = await updateModel(pool, a, id, { name: 'Renamed', unit: 'in' })
    expect(u).toMatchObject({ name: 'Renamed', unit: 'in', extension: '.stl', sizeBytes: 100 })
    const onlyUnit = await updateModel(pool, a, id, { unit: 'cm' })
    expect(onlyUnit).toMatchObject({ name: 'Renamed', unit: 'cm' })
  })

  it('deleteModel is false for another user and removes pending, ready and failed rows for the owner', async () => {
    const a = user('del')
    const ids: string[] = []
    for (let i = 0; i < 3; i++) {
      const r = await insertPending(pool, mk(a))
      if (r.ok) ids.push(r.model.id)
    }
    await markReady(pool, a, ids[0]!)
    await markFailed(pool, a, ids[1]!)
    for (const id of ids) {
      expect(await deleteModel(pool, user('del-b'), id)).toBe(false)
      expect(await deleteModel(pool, a, id)).toBe(true)
      expect(await deleteModel(pool, a, id)).toBe(false)
    }
  })

  it('listPendingOlderThan returns only old pending rows', async () => {
    const a = user('old')
    const oldId = uuid()
    const readyId = uuid()
    const row = (id: string, status: string, uploaded: string) =>
      pool.query(
        `insert into models (id, user_id, name, extension, size_bytes, storage_key, status, created_at, uploaded_at)
         values ($1, $2, 'm', '.stl', 1, $3, $4, now() - interval '2 days', ${uploaded})`,
        [id, a, `users/${a}/${id}.stl`, status],
      )
    await row(oldId, 'pending', 'null')
    await row(readyId, 'ready', 'now()')
    await insertPending(pool, mk(a))
    const found = await listPendingOlderThan(pool, new Date(Date.now() - 24 * 3600 * 1000))
    const mine = found.filter((m) => m.userId === a)
    expect(mine.map((m) => m.id)).toEqual([oldId])
  })

  it('full flow through the handler with a real database and a fake bucket', async () => {
    const a = user('flow-a')
    const b = user('flow-b')
    const s3 = fakeS3()
    const handler = createModelsHandler({
      baseUrl: BASE,
      getUserId: async (r) => r.headers.get('x-test-user'),
      store: bindStore(pool),
      s3: s3.s3,
      allow: async () => true,
    })
    const call = (method: string, path: string, who: string, body?: unknown) =>
      handler(
        new Request(BASE + path, {
          method,
          headers: { origin: BASE, 'x-test-user': who, 'content-type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      )
    const created = await call('POST', '/api/models', a, { name: 'Wing', extension: '.stl', sizeBytes: 50, unit: 'mm' })
    expect(created.status).toBe(201)
    const id = ((await created.json()) as any).model.id as string
    s3.objects.set(`users/${a}/${id}.stl`, { sizeBytes: 50, contentType: 'model/stl' })
    expect((await call('POST', `/api/models/${id}/complete`, b)).status).toBe(404)
    expect((await call('POST', `/api/models/${id}/complete`, a)).status).toBe(200)
    expect((await call('GET', `/api/models/${id}/file`, b)).status).toBe(404)
    expect((await call('GET', `/api/models/${id}/file`, a)).status).toBe(200)
    expect((await call('PATCH', `/api/models/${id}`, a, { name: 'Renamed' })).status).toBe(200)
    expect((await call('DELETE', `/api/models/${id}`, b)).status).toBe(404)
    expect((await call('DELETE', `/api/models/${id}`, a)).status).toBe(204)
    expect(s3.objects.has(`users/${a}/${id}.stl`)).toBe(false)
    expect(await listModels(pool, a)).toHaveLength(0)
  })

  it('deleteUserModels removes objects then rows for that user only', async () => {
    const a = user('acct-a')
    const b = user('acct-b')
    const s3 = fakeS3()
    const mine = await insertPending(pool, mk(a))
    await insertPending(pool, mk(a))
    await insertPending(pool, mk(b))
    await deleteUserModels(bindStore(pool), s3.s3, a)
    expect(s3.ops('delete')).toHaveLength(2)
    expect(await listModels(pool, a)).toHaveLength(0)
    expect(await listModels(pool, b)).toHaveLength(1)
    expect(mine.ok).toBe(true)
  })
})
