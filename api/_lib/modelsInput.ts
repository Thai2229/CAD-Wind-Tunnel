export const MAX_BYTES = 50 * 1024 * 1024
export const MAX_CAD_BYTES = 20 * 1024 * 1024

export const EXTENSIONS = ['.stl', '.obj', '.glb', '.ply', '.step', '.stp', '.iges', '.igs']
const CAD_EXTENSIONS = ['.step', '.stp', '.iges', '.igs']
const UNITS = ['mm', 'cm', 'm', 'in']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SAFE_USER_ID = /^[A-Za-z0-9_-]{1,128}$/
// control, format (direction marks, zero width), line and paragraph separators
const BAD_NAME_CHARS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u

export type CreateInput = { name: string; extension: string; sizeBytes: number; unit: string }
type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

function asRecord(body: unknown): Record<string, unknown> | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return null
  }
  return body as Record<string, unknown>
}

function checkName(name: unknown): string | null {
  if (typeof name !== 'string') {
    return null
  }
  const trimmed = name.trim()
  if (trimmed === '' || [...trimmed].length > 200 || BAD_NAME_CHARS.test(trimmed)) {
    return null
  }
  return trimmed
}

function checkUnit(unit: unknown): string | null {
  if (typeof unit !== 'string' || !UNITS.includes(unit)) {
    return null
  }
  return unit
}

export function parseCreateBody(body: unknown): Parsed<CreateInput> {
  const record = asRecord(body)
  if (record === null) {
    return { ok: false, error: 'Send a JSON object' }
  }
  if (Object.keys(record).some((key) => !['name', 'extension', 'sizeBytes', 'unit'].includes(key))) {
    return { ok: false, error: 'Unknown field in the request' }
  }
  const name = checkName(record.name)
  if (name === null) {
    return { ok: false, error: 'Name must be 1 to 200 characters with no control characters' }
  }
  const extension = record.extension
  if (typeof extension !== 'string' || !EXTENSIONS.includes(extension)) {
    return { ok: false, error: 'This file type is not supported' }
  }
  const unit = checkUnit(record.unit)
  if (unit === null) {
    return { ok: false, error: 'Unit must be mm, cm, m or in' }
  }
  const sizeBytes = record.sizeBytes
  let max = MAX_BYTES
  if (CAD_EXTENSIONS.includes(extension)) {
    max = MAX_CAD_BYTES
  }
  if (typeof sizeBytes !== 'number' || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > max) {
    return { ok: false, error: 'The file size is not allowed' }
  }
  return { ok: true, value: { name, extension, sizeBytes, unit } }
}

export function parsePatchBody(body: unknown): Parsed<{ name?: string; unit?: string }> {
  const record = asRecord(body)
  if (record === null) {
    return { ok: false, error: 'Send a JSON object' }
  }
  const keys = Object.keys(record)
  if (keys.length === 0 || keys.some((key) => key !== 'name' && key !== 'unit')) {
    return { ok: false, error: 'Only name and unit can be changed' }
  }
  const value: { name?: string; unit?: string } = {}
  if ('name' in record) {
    const name = checkName(record.name)
    if (name === null) {
      return { ok: false, error: 'Name must be 1 to 200 characters with no control characters' }
    }
    value.name = name
  }
  if ('unit' in record) {
    const unit = checkUnit(record.unit)
    if (unit === null) {
      return { ok: false, error: 'Unit must be mm, cm, m or in' }
    }
    value.unit = unit
  }
  return { ok: true, value }
}

export function isModelId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

// The only place a storage key is made. Nothing the user typed goes into it.
export function buildStorageKey(userId: string, modelId: string, extension: string): string {
  if (!SAFE_USER_ID.test(userId) || !isModelId(modelId) || !EXTENSIONS.includes(extension)) {
    throw new Error('Cannot build a storage key')
  }
  return `users/${userId}/${modelId}${extension}`
}
