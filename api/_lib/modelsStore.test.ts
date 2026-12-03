import { describe, expect, it } from 'vitest'
import { bindStore, deleteModel, getOwned, insertPending, listModels, listPendingOlderThan, markFailed, markReady, updateModel } from './modelsStore'

const ID = '3f2b8c1e-9d4a-4e6f-8a1b-2c3d4e5f6a7b'
const input = { userId: 'u1', id: ID, name: 'Wing', extension: '.stl', sizeBytes: 100, unit: 'mm' }
const dbRow = {
  id: ID,
  user_id: 'u1',
  name: 'Wing',
  extension: '.stl',
  size_bytes: '100', // pg returns bigint as a string
  unit: 'mm',
  storage_key: `users/u1/${ID}.stl`,
  status: 'pending',
  created_at: new Date('2026-01-01T00:00:00Z'),
  uploaded_at: null,
  updated_at: new Date('2026-01-01T00:00:00Z'),
}

// A pg-like client that records the SQL and answers with canned rows or an error.
function fakeDb(answer: { rows?: unknown[]; error?: unknown } = {}) {
  const calls: { text: string; params: unknown[] }[] = []
  return {
    calls,
    db: {
      async query(text: string, params: unknown[] = []) {
        calls.push({ text, params })
        if (answer.error) {
          throw answer.error
        }
        const rows = answer.rows ?? []
        return { rows, rowCount: rows.length }
      },
    },
  }
}

describe('row mapping', () => {
  it('maps snake_case to camelCase and bigint strings to numbers', async () => {
    const { db } = fakeDb({ rows: [dbRow] })
    const [row] = await listModels(db, 'u1')
    expect(row).toEqual({
      id: ID,
      userId: 'u1',
      name: 'Wing',
      extension: '.stl',
      sizeBytes: 100,
      unit: 'mm',
      storageKey: `users/u1/${ID}.stl`,
      status: 'pending',
      createdAt: dbRow.created_at,
      uploadedAt: null,
      updatedAt: dbRow.updated_at,
    })
  })
})

describe('ownership in SQL', () => {
  it('every per-user function filters by user_id with a bound parameter and never interpolates', async () => {
    const hostile = "u1' or '1'='1"
    const calls = [
      (db: ReturnType<typeof fakeDb>['db']) => listModels(db, hostile),
      (db: ReturnType<typeof fakeDb>['db']) => getOwned(db, hostile, ID),
      (db: ReturnType<typeof fakeDb>['db']) => markReady(db, hostile, ID),
      (db: ReturnType<typeof fakeDb>['db']) => markFailed(db, hostile, ID),
      (db: ReturnType<typeof fakeDb>['db']) => updateModel(db, hostile, ID, { name: 'n' }),
      (db: ReturnType<typeof fakeDb>['db']) => deleteModel(db, hostile, ID),
    ]
    for (const run of calls) {
      const { db, calls: seen } = fakeDb()
      await run(db)
      expect(seen).toHaveLength(1)
      expect(seen[0]!.text).toMatch(/user_id\s*=\s*\$\d/)
      expect(seen[0]!.text).not.toContain(hostile)
      expect(seen[0]!.params).toContain(hostile)
    }
  })
})

describe('getOwned', () => {
  it('returns null when no row matches (missing or another user)', async () => {
    expect(await getOwned(fakeDb().db, 'u2', ID)).toBeNull()
  })
  it('returns the mapped row when it matches', async () => {
    const row = await getOwned(fakeDb({ rows: [dbRow] }).db, 'u1', ID)
    expect(row?.id).toBe(ID)
  })
})

describe('insertPending', () => {
  it('inserts a pending row with the server-built key as bound parameters', async () => {
    const { db, calls } = fakeDb({ rows: [dbRow] })
    const r = await insertPending(db, input)
    expect(r.ok).toBe(true)
    expect(calls[0]!.text).toMatch(/insert into models/i)
    expect(calls[0]!.params).toContain(`users/u1/${ID}.stl`)
    expect(calls[0]!.params).toContain('Wing')
    expect(calls[0]!.text).not.toContain('Wing')
  })
  it('maps the trigger limit error to { ok:false, reason:"limit" }', async () => {
    const error = Object.assign(new Error('model limit reached: at most 5 models per user'), { code: '23514' })
    expect(await insertPending(fakeDb({ error }).db, input)).toEqual({ ok: false, reason: 'limit' })
  })
  it('rethrows every other error, including other check violations', async () => {
    const size = Object.assign(new Error('new row violates check constraint "models_size_check"'), { code: '23514' })
    await expect(insertPending(fakeDb({ error: size }).db, input)).rejects.toBe(size)
    const down = new Error('connection terminated')
    await expect(insertPending(fakeDb({ error: down }).db, input)).rejects.toBe(down)
  })
})

describe('markReady / markFailed', () => {
  it('are conditional on status = pending and on the owner', async () => {
    for (const run of [markReady, markFailed]) {
      const { db, calls } = fakeDb({ rows: [dbRow] })
      await run(db, 'u1', ID)
      expect(calls[0]!.text).toMatch(/where[\s\S]*status\s*=\s*'pending'/i)
      expect(calls[0]!.text).toMatch(/user_id\s*=\s*\$\d/)
    }
  })
  it('markReady sets uploaded_at (the table requires it for ready)', async () => {
    const { db, calls } = fakeDb({ rows: [dbRow] })
    await markReady(db, 'u1', ID)
    expect(calls[0]!.text).toMatch(/uploaded_at\s*=\s*now\(\)/i)
  })
  it('return null when zero rows were updated', async () => {
    expect(await markReady(fakeDb().db, 'u1', ID)).toBeNull()
    expect(await markFailed(fakeDb().db, 'u1', ID)).toBeNull()
  })
})

describe('updateModel', () => {
  it('only ever sets name and unit', async () => {
    const { db, calls } = fakeDb({ rows: [dbRow] })
    await updateModel(db, 'u1', ID, { name: 'N', unit: 'in' })
    const set = calls[0]!.text.match(/set([\s\S]*?)where/i)![1]!
    expect(set).toMatch(/name/)
    expect(set).toMatch(/unit/)
    expect(set).not.toMatch(/status|size_bytes|storage_key|extension|user_id/)
  })
  it('updates only the supplied field', async () => {
    const { db, calls } = fakeDb({ rows: [dbRow] })
    await updateModel(db, 'u1', ID, { unit: 'cm' })
    const set = calls[0]!.text.match(/set([\s\S]*?)where/i)![1]!
    expect(set).not.toMatch(/\bname\b/)
  })
  it('returns null when nothing matched', async () => {
    expect(await updateModel(fakeDb().db, 'u2', ID, { name: 'x' })).toBeNull()
  })
  it('refuses an empty patch without touching the database', async () => {
    const { db, calls } = fakeDb()
    await expect(updateModel(db, 'u1', ID, {})).rejects.toThrow()
    expect(calls).toHaveLength(0)
  })
})

describe('deleteModel', () => {
  it('is true when a row was deleted and false when none matched', async () => {
    expect(await deleteModel(fakeDb({ rows: [{ id: ID }] }).db, 'u1', ID)).toBe(true)
    expect(await deleteModel(fakeDb().db, 'u2', ID)).toBe(false)
  })
})

describe('listPendingOlderThan', () => {
  it('selects pending rows created before the cutoff, across users, oldest first', async () => {
    const { db, calls } = fakeDb({ rows: [dbRow] })
    const cutoff = new Date('2026-01-02T00:00:00Z')
    const rows = await listPendingOlderThan(db, cutoff)
    expect(rows).toHaveLength(1)
    expect(calls[0]!.text).toMatch(/status\s*=\s*'pending'/i)
    expect(calls[0]!.text).toMatch(/created_at\s*<\s*\$1/i)
    expect(calls[0]!.params[0]).toEqual(cutoff)
  })
})

describe('bindStore', () => {
  it('exposes the functions without the db argument', async () => {
    const { db, calls } = fakeDb({ rows: [dbRow] })
    const store = bindStore(db)
    expect(await store.list('u1')).toHaveLength(1)
    expect((await store.getOwned('u1', ID))?.id).toBe(ID)
    expect((await store.insertPending(input)).ok).toBe(true)
    expect((await store.markReady('u1', ID))?.id).toBe(ID)
    expect((await store.markFailed('u1', ID))?.id).toBe(ID)
    expect((await store.update('u1', ID, { name: 'x' }))?.id).toBe(ID)
    expect(typeof (await store.remove('u1', ID))).toBe('boolean')
    expect(calls).toHaveLength(7)
  })
})
