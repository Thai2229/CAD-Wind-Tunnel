import { MAX_BYTES } from './modelsInput.js'

export const UPLOAD_EXPIRES_SEC = 60
export const DOWNLOAD_EXPIRES_SEC = 60

const CONTENT_TYPES: Record<string, string> = {
  '.stl': 'model/stl',
  '.obj': 'model/obj',
  '.glb': 'model/gltf-binary',
  '.ply': 'application/x-ply',
  '.step': 'model/step',
  '.stp': 'model/step',
  '.iges': 'model/iges',
  '.igs': 'model/iges',
}
const KEY = /^users\/[A-Za-z0-9_-]+\/[0-9a-f-]{36}\.[a-z]+$/

// What the handler needs from S3. The real one is built in api/models.ts; tests use a fake.
export type S3Port = {
  presignPost(args: {
    key: string
    fields: Record<string, string>
    conditions: (string | number)[][]
    expiresSec: number
  }): Promise<{ url: string; fields: Record<string, string> }>
  presignGet(args: { key: string; expiresSec: number; responseContentDisposition: string }): Promise<string>
  head(key: string): Promise<{ sizeBytes: number; contentType?: string } | null>
  delete(key: string): Promise<void>
}

type Row = { storageKey: string; extension: string; sizeBytes: number }

export function contentTypeFor(extension: string): string {
  if (!Object.hasOwn(CONTENT_TYPES, extension)) {
    throw new Error('Unsupported extension')
  }
  return CONTENT_TYPES[extension]!
}

function checkKey(row: Row) {
  if (!KEY.test(row.storageKey) || !row.storageKey.endsWith(row.extension)) {
    throw new Error('Bad storage key')
  }
}

// The signed form pins the key, the content type and a size range of exactly the declared size.
export async function createUpload(s3: S3Port, row: Row) {
  checkKey(row)
  const contentType = contentTypeFor(row.extension)
  if (!Number.isSafeInteger(row.sizeBytes) || row.sizeBytes < 1 || row.sizeBytes > MAX_BYTES) {
    throw new Error('Bad size')
  }
  return s3.presignPost({
    key: row.storageKey,
    fields: { 'Content-Type': contentType },
    conditions: [
      ['content-length-range', row.sizeBytes, row.sizeBytes],
      ['eq', '$Content-Type', contentType],
    ],
    expiresSec: UPLOAD_EXPIRES_SEC,
  })
}

// The file name is never part of the response headers.
export async function createDownloadUrl(s3: S3Port, row: Row): Promise<string> {
  checkKey(row)
  return s3.presignGet({ key: row.storageKey, expiresSec: DOWNLOAD_EXPIRES_SEC, responseContentDisposition: 'attachment' })
}

// A storage error is thrown, not turned into false, so a network fault never marks a good upload failed.
export async function objectMatchesRow(s3: S3Port, row: Row): Promise<boolean> {
  const found = await s3.head(row.storageKey)
  return found !== null && found.sizeBytes === row.sizeBytes && found.contentType === contentTypeFor(row.extension)
}

// Our IAM user has no s3:ListBucket, so S3 answers 403 instead of 404 for a missing object.
export function isMissingObject(error: unknown): boolean {
  const status = (error as { $metadata?: { httpStatusCode?: number } } | undefined)?.$metadata?.httpStatusCode
  return status === 404 || status === 403
}
