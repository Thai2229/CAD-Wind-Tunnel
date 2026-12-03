import { describe, expect, it } from 'vitest'
import { deleteUserModels } from './deleteUserModels'
import { fakeS3, fakeStore } from './modelsFakes'

const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333']

async function seed(store: ReturnType<typeof fakeStore>['store'], userId: string, n: number) {
  for (let i = 0; i < n; i++) {
    await store.insertPending({ userId, id: ids[i]!, name: 'm' + i, extension: '.stl', sizeBytes: 5, unit: 'mm' })
  }
}

describe('deleteUserModels', () => {
  it('deletes every object of the user (any status), then the rows, and leaves other users alone', async () => {
    const { store, rows, calls } = fakeStore()
    const { s3, ops } = fakeS3()
    await seed(store, 'u1', 3)
    await seed(store, 'u2', 1)
    await store.markReady('u1', ids[0]!)
    await store.markFailed('u1', ids[1]!)
    calls.length = 0
    await deleteUserModels(store, s3, 'u1')
    expect(ops('delete').map((c) => c.args.key).sort()).toEqual(ids.map((id) => `users/u1/${id}.stl`).sort())
    expect(rows.map((r) => r.userId)).toEqual(['u2'])
  })

  it('removes objects before rows: if storage fails, no row is removed and the error propagates (safe to retry)', async () => {
    const { store, rows } = fakeStore()
    const { s3, failing } = fakeS3()
    await seed(store, 'u1', 2)
    failing.add('delete')
    await expect(deleteUserModels(store, s3, 'u1')).rejects.toThrow()
    expect(rows).toHaveLength(2)
  })

  it('can be run again after a failure and then finishes', async () => {
    const { store, rows } = fakeStore()
    const { s3, failing } = fakeS3()
    await seed(store, 'u1', 2)
    failing.add('delete')
    await expect(deleteUserModels(store, s3, 'u1')).rejects.toThrow()
    failing.clear()
    await deleteUserModels(store, s3, 'u1')
    expect(rows).toHaveLength(0)
  })

  it('succeeds with nothing to do, even when storage is not configured', async () => {
    const { store } = fakeStore()
    await expect(deleteUserModels(store, null, 'nobody')).resolves.toBeUndefined()
  })

  it('refuses (does not drop rows) when the user has rows but storage is not configured', async () => {
    const { store, rows } = fakeStore()
    await seed(store, 'u1', 1)
    await expect(deleteUserModels(store, null, 'u1')).rejects.toThrow()
    expect(rows).toHaveLength(1)
  })

  it('refuses an empty user id so it can never match everyone', async () => {
    const { store } = fakeStore()
    const { s3 } = fakeS3()
    await expect(deleteUserModels(store, s3, '')).rejects.toThrow()
  })
})
