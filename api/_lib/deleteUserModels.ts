import type { ModelsStore } from './modelsStore.js'
import type { S3Port } from './presign.js'

// For account deletion. Objects go first and rows after, so a storage failure leaves the rows
// in place and the whole thing can simply be run again.
export async function deleteUserModels(store: ModelsStore, s3: S3Port | null, userId: string): Promise<void> {
  if (userId === '') {
    throw new Error('A user id is required')
  }
  const rows = await store.list(userId)
  if (rows.length === 0) {
    return
  }
  if (s3 === null) {
    throw new Error('Storage is not configured, so the files cannot be removed')
  }
  for (const row of rows) {
    await s3.delete(row.storageKey)
  }
  for (const row of rows) {
    await store.remove(userId, row.id)
  }
}
