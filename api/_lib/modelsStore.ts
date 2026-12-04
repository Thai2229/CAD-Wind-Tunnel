import { buildStorageKey } from './modelsInput.js'

export type ModelRow = {
  id: string
  userId: string
  name: string
  extension: string
  sizeBytes: number
  unit: string
  storageKey: string
  status: 'pending' | 'ready' | 'failed'
  createdAt: Date
  uploadedAt: Date | null
  updatedAt: Date
}

export type NewModel = { userId: string; id: string; name: string; extension: string; sizeBytes: number; unit: string }

// A pg Pool or client fits this.
export type Db = { query(text: string, params?: unknown[]): Promise<{ rows: unknown[] }> }

export type ModelsStore = {
  list(userId: string): Promise<ModelRow[]>
  insertPending(input: NewModel): Promise<{ ok: true; model: ModelRow } | { ok: false; reason: 'limit' }>
  getOwned(userId: string, id: string): Promise<ModelRow | null>
  markReady(userId: string, id: string): Promise<ModelRow | null>
  markFailed(userId: string, id: string): Promise<ModelRow | null>
  update(userId: string, id: string, patch: { name?: string; unit?: string }): Promise<ModelRow | null>
  remove(userId: string, id: string): Promise<boolean>
}

function toRow(raw: unknown): ModelRow {
  const r = raw as Record<string, any>
  return {
    id: r.id,
    userId: r.user_id,
    name: r.name,
    extension: r.extension,
    sizeBytes: Number(r.size_bytes),
    unit: r.unit,
    storageKey: r.storage_key,
    status: r.status,
    createdAt: r.created_at,
    uploadedAt: r.uploaded_at,
    updatedAt: r.updated_at,
  }
}

function firstRow(rows: unknown[]): ModelRow | null {
  if (rows.length === 0) {
    return null
  }
  return toRow(rows[0])
}

export async function listModels(db: Db, userId: string): Promise<ModelRow[]> {
  const result = await db.query('select * from models where user_id = $1 order by created_at, id', [userId])
  return result.rows.map(toRow)
}

export async function getOwned(db: Db, userId: string, id: string): Promise<ModelRow | null> {
  const result = await db.query('select * from models where id = $1 and user_id = $2', [id, userId])
  return firstRow(result.rows)
}

// The 5-model limit is a database trigger; its error becomes reason "limit". Every other error is rethrown.
export async function insertPending(db: Db, input: NewModel): Promise<{ ok: true; model: ModelRow } | { ok: false; reason: 'limit' }> {
  const key = buildStorageKey(input.userId, input.id, input.extension)
  try {
    const result = await db.query(
      `insert into models (id, user_id, name, extension, size_bytes, unit, storage_key)
       values ($1, $2, $3, $4, $5, $6, $7) returning *`,
      [input.id, input.userId, input.name, input.extension, input.sizeBytes, input.unit, key],
    )
    return { ok: true, model: toRow(result.rows[0]) }
  } catch (error) {
    const e = error as { code?: string; message?: string }
    if (e.code === '23514' && typeof e.message === 'string' && e.message.includes('model limit reached')) {
      return { ok: false, reason: 'limit' }
    }
    throw error
  }
}

// Only a pending row can change status, and only for its owner.
export async function markReady(db: Db, userId: string, id: string): Promise<ModelRow | null> {
  const result = await db.query(
    `update models set status = 'ready', uploaded_at = now() where id = $1 and user_id = $2 and status = 'pending' returning *`,
    [id, userId],
  )
  return firstRow(result.rows)
}

export async function markFailed(db: Db, userId: string, id: string): Promise<ModelRow | null> {
  const result = await db.query(`update models set status = 'failed' where id = $1 and user_id = $2 and status = 'pending' returning *`, [id, userId])
  return firstRow(result.rows)
}

export async function updateModel(db: Db, userId: string, id: string, patch: { name?: string; unit?: string }): Promise<ModelRow | null> {
  const sets: string[] = []
  const params: unknown[] = []
  if (patch.name !== undefined) {
    params.push(patch.name)
    sets.push('name = $' + params.length)
  }
  if (patch.unit !== undefined) {
    params.push(patch.unit)
    sets.push('unit = $' + params.length)
  }
  if (sets.length === 0) {
    throw new Error('Nothing to update')
  }
  params.push(id, userId)
  const result = await db.query(
    `update models set ${sets.join(', ')} where id = $${params.length - 1} and user_id = $${params.length} returning *`,
    params,
  )
  return firstRow(result.rows)
}

export async function deleteModel(db: Db, userId: string, id: string): Promise<boolean> {
  const result = await db.query('delete from models where id = $1 and user_id = $2 returning id', [id, userId])
  return result.rows.length > 0
}

// For the cleanup job: uploads that never finished, across users, oldest first.
export async function listPendingOlderThan(db: Db, cutoff: Date): Promise<ModelRow[]> {
  const result = await db.query(`select * from models where status = 'pending' and created_at < $1 order by created_at`, [cutoff])
  return result.rows.map(toRow)
}

export function bindStore(db: Db): ModelsStore {
  return {
    list: (userId) => listModels(db, userId),
    insertPending: (input) => insertPending(db, input),
    getOwned: (userId, id) => getOwned(db, userId, id),
    markReady: (userId, id) => markReady(db, userId, id),
    markFailed: (userId, id) => markFailed(db, userId, id),
    update: (userId, id, patch) => updateModel(db, userId, id, patch),
    remove: (userId, id) => deleteModel(db, userId, id),
  }
}
