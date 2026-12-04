import type { ModelRow, ModelsStore } from './modelsStore'
import type { S3Port } from './presign'

// Test support only (never imported by app code): an in-memory ModelsStore and a fake S3Port.

export function fakeStore(limit = 5) {
  const rows: ModelRow[] = []
  const calls: string[] = []
  const store: ModelsStore = {
    async list(userId) {
      calls.push('list')
      return rows.filter((r) => r.userId === userId)
    },
    async insertPending(input) {
      calls.push('insertPending')
      if (rows.filter((r) => r.userId === input.userId).length >= limit) {
        return { ok: false, reason: 'limit' }
      }
      const now = new Date()
      const model: ModelRow = {
        id: input.id,
        userId: input.userId,
        name: input.name,
        extension: input.extension,
        sizeBytes: input.sizeBytes,
        unit: input.unit,
        storageKey: `users/${input.userId}/${input.id}${input.extension}`,
        status: 'pending',
        createdAt: now,
        uploadedAt: null,
        updatedAt: now,
      }
      rows.push(model)
      return { ok: true, model }
    },
    async getOwned(userId, id) {
      calls.push('getOwned')
      return rows.find((r) => r.id === id && r.userId === userId) ?? null
    },
    async markReady(userId, id) {
      calls.push('markReady')
      const row = rows.find((r) => r.id === id && r.userId === userId && r.status === 'pending')
      if (!row) {
        return null
      }
      row.status = 'ready'
      row.uploadedAt = new Date()
      return row
    },
    async markFailed(userId, id) {
      calls.push('markFailed')
      const row = rows.find((r) => r.id === id && r.userId === userId && r.status === 'pending')
      if (!row) {
        return null
      }
      row.status = 'failed'
      return row
    },
    async update(userId, id, patch) {
      calls.push('update')
      const row = rows.find((r) => r.id === id && r.userId === userId)
      if (!row) {
        return null
      }
      if (patch.name !== undefined) {
        row.name = patch.name
      }
      if (patch.unit !== undefined) {
        row.unit = patch.unit
      }
      return row
    },
    async remove(userId, id) {
      calls.push('remove')
      const at = rows.findIndex((r) => r.id === id && r.userId === userId)
      if (at < 0) {
        return false
      }
      rows.splice(at, 1)
      return true
    },
  }
  return { store, rows, calls }
}

export function fakeS3() {
  const objects = new Map<string, { sizeBytes: number; contentType?: string }>()
  const calls: { op: string; args: Record<string, unknown> }[] = []
  const failing = new Set<string>()
  const s3: S3Port = {
    async presignPost(args) {
      calls.push({ op: 'presignPost', args: args as unknown as Record<string, unknown> })
      return { url: 'https://bucket.test/', fields: { key: args.key, ...args.fields, policy: 'fake-policy' } }
    },
    async presignGet(args) {
      calls.push({ op: 'presignGet', args: args as unknown as Record<string, unknown> })
      return `https://bucket.test/${args.key}?sig=fake`
    },
    async head(key) {
      calls.push({ op: 'head', args: { key } })
      if (failing.has('head')) {
        throw new Error('network down: secret-host.internal')
      }
      return objects.get(key) ?? null
    },
    async delete(key) {
      calls.push({ op: 'delete', args: { key } })
      if (failing.has('delete')) {
        throw new Error('network down: secret-host.internal')
      }
      objects.delete(key)
    },
  }
  return { s3, objects, calls, failing, ops: (op: string) => calls.filter((c) => c.op === op) }
}
