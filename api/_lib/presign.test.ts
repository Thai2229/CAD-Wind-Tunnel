import { describe, expect, it } from 'vitest'
import { fakeS3 } from './modelsFakes'
import { contentTypeFor, isMissingObject, createDownloadUrl, createUpload, DOWNLOAD_EXPIRES_SEC, objectMatchesRow, UPLOAD_EXPIRES_SEC } from './presign'

const ID = '3f2b8c1e-9d4a-4e6f-8a1b-2c3d4e5f6a7b'
const row = { storageKey: `users/u1/${ID}.stl`, extension: '.stl', sizeBytes: 12345 }

describe('contentTypeFor', () => {
  it('is fixed per extension and never application/octet-stream guesswork from the client', () => {
    expect(contentTypeFor('.stl')).toBe('model/stl')
    expect(contentTypeFor('.glb')).toBe('model/gltf-binary')
    for (const ext of ['.stl', '.obj', '.glb', '.ply', '.step', '.stp', '.iges', '.igs']) {
      expect(contentTypeFor(ext)).toMatch(/^[a-z]+\/[a-z0-9.+-]+$/)
    }
  })
  it('throws for an extension outside the allowlist', () => {
    expect(() => contentTypeFor('.html')).toThrow()
  })
})

describe('expiry', () => {
  it('uploads last 60 to 300 seconds and downloads at most 60', () => {
    expect(UPLOAD_EXPIRES_SEC).toBeGreaterThanOrEqual(60)
    expect(UPLOAD_EXPIRES_SEC).toBeLessThanOrEqual(300)
    expect(DOWNLOAD_EXPIRES_SEC).toBeGreaterThan(0)
    expect(DOWNLOAD_EXPIRES_SEC).toBeLessThanOrEqual(60)
  })
})

describe('createUpload', () => {
  it('signs a POST with the fixed key, fixed content type and a size range of exactly the declared size', async () => {
    const { s3, ops } = fakeS3()
    const result = await createUpload(s3, row)
    expect(result.url).toBe('https://bucket.test/')
    expect(result.fields.key).toBe(row.storageKey)
    const [call] = ops('presignPost')
    expect(ops('presignPost')).toHaveLength(1)
    const args = call!.args as { key: string; fields: Record<string, string>; conditions: unknown[]; expiresSec: number }
    expect(args.key).toBe(row.storageKey)
    expect(args.fields['Content-Type']).toBe('model/stl')
    expect(args.conditions).toContainEqual(['content-length-range', 12345, 12345])
    expect(args.conditions).toContainEqual(['eq', '$Content-Type', 'model/stl'])
    expect(args.expiresSec).toBe(UPLOAD_EXPIRES_SEC)
  })
  it('does not let a caller change the key, type or range through the row fields it did not own', async () => {
    const { s3, ops } = fakeS3()
    await createUpload(s3, { ...row, extension: '.glb', storageKey: `users/u1/${ID}.glb`, sizeBytes: 1 })
    const args = ops('presignPost')[0]!.args as { fields: Record<string, string>; conditions: unknown[] }
    expect(args.fields['Content-Type']).toBe('model/gltf-binary')
    expect(args.conditions).toContainEqual(['content-length-range', 1, 1])
  })
  it('refuses a key outside users/ or with path tricks, and an extension not in the allowlist', async () => {
    const { s3, ops } = fakeS3()
    await expect(createUpload(s3, { ...row, storageKey: '../other.stl' })).rejects.toThrow()
    await expect(createUpload(s3, { ...row, storageKey: 'public/x.stl' })).rejects.toThrow()
    await expect(createUpload(s3, { ...row, extension: '.html' })).rejects.toThrow()
    await expect(createUpload(s3, { ...row, sizeBytes: 0 })).rejects.toThrow()
    expect(ops('presignPost')).toHaveLength(0)
  })
})

describe('createDownloadUrl', () => {
  it('signs a short GET for the stored key forcing attachment', async () => {
    const { s3, ops } = fakeS3()
    const url = await createDownloadUrl(s3, row)
    expect(url).toContain(row.storageKey)
    const args = ops('presignGet')[0]!.args
    expect(args.key).toBe(row.storageKey)
    expect(args.expiresSec).toBe(DOWNLOAD_EXPIRES_SEC)
    expect(String(args.responseContentDisposition)).toMatch(/^attachment/)
  })
  it('never puts a file name into the disposition', async () => {
    const { s3, ops } = fakeS3()
    await createDownloadUrl(s3, { ...row, name: 'evil";x.stl' } as typeof row)
    expect(String(ops('presignGet')[0]!.args.responseContentDisposition)).not.toContain('evil')
  })
})

describe('objectMatchesRow', () => {
  it('is true when the object exists with exactly the row size', async () => {
    const { s3, objects } = fakeS3()
    objects.set(row.storageKey, { sizeBytes: 12345, contentType: 'model/stl' })
    expect(await objectMatchesRow(s3, row)).toBe(true)
  })
  it('is false for a missing object, a smaller object or a larger object', async () => {
    const { s3, objects } = fakeS3()
    expect(await objectMatchesRow(s3, row)).toBe(false)
    objects.set(row.storageKey, { sizeBytes: 12344 })
    expect(await objectMatchesRow(s3, row)).toBe(false)
    objects.set(row.storageKey, { sizeBytes: 12346 })
    expect(await objectMatchesRow(s3, row)).toBe(false)
  })
  it('is false when the stored content type is not the one for the extension', async () => {
    const { s3, objects } = fakeS3()
    objects.set(row.storageKey, { sizeBytes: 12345, contentType: 'text/html' })
    expect(await objectMatchesRow(s3, row)).toBe(false)
  })
  it('lets a storage error propagate instead of answering false', async () => {
    const { s3, failing } = fakeS3()
    failing.add('head')
    await expect(objectMatchesRow(s3, row)).rejects.toThrow()
  })
  it('heads only the row key', async () => {
    const { s3, ops } = fakeS3()
    await objectMatchesRow(s3, row)
    expect(ops('head').map((c) => c.args.key)).toEqual([row.storageKey])
  })
})

describe('isMissingObject', () => {
  it.each([[404, true], [403, true], [500, false], [200, false]])('status %i -> %s', (status, expected) => {
    expect(isMissingObject({ $metadata: { httpStatusCode: status } })).toBe(expected)
  })
  it('is false for errors without a status', () => {
    expect(isMissingObject(new Error('network'))).toBe(false)
    expect(isMissingObject(undefined)).toBe(false)
  })
})
