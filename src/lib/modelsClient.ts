import { ACCEPTED_EXTENSIONS, MAX_FILE_BYTES, validateUpload } from './validateUpload'
import { UNITS, validateName, type SavedModel } from './modelsView'
import { MODEL_BUCKET_ORIGINS } from './pageCsp'
import type { LengthUnit } from './aero'

export type Reason = 'signed_out' | 'not_found' | 'limit' | 'too_large' | 'rate_limited' | 'unavailable' | 'failed'
export type Fail = { ok: false; reason: Reason; message: string }

// Fixed texts: nothing the server or the network says is shown.
const MESSAGES: Record<Reason, string> = {
  signed_out: 'Sign in to save models.',
  not_found: 'That model could not be found. It may have been deleted.',
  limit: 'You can save up to 5 models. Delete one to make room.',
  too_large: 'This file is too large to save.',
  rate_limited: 'Too many requests. Wait a minute and try again.',
  unavailable: 'Saved models are not available right now. Try again later.',
  failed: 'Something went wrong. Please try again.',
}

function fail(reason: Reason, message = MESSAGES[reason]): Fail {
  return { ok: false, reason, message }
}

function reasonFor(status: number, body: unknown): Reason {
  if (status === 401) return 'signed_out'
  if (status === 404) return 'not_found'
  if (status === 409 && (body as { code?: unknown } | null)?.code === 'model_limit') return 'limit'
  if (status === 413) return 'too_large'
  if (status === 429) return 'rate_limited'
  if (status === 503) return 'unavailable'
  return 'failed'
}

// A signed link is only followed when it is https and on one of our two buckets.
function isBucketUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && MODEL_BUCKET_ORIGINS.includes(u.origin)
  } catch {
    return false
  }
}

function isModel(v: unknown): v is SavedModel {
  const m = v as Record<string, unknown> | null
  return (
    typeof m === 'object' &&
    m !== null &&
    typeof m.id === 'string' &&
    typeof m.name === 'string' &&
    validateName(m.name).ok &&
    typeof m.extension === 'string' &&
    ACCEPTED_EXTENSIONS.includes(m.extension) &&
    typeof m.sizeBytes === 'number' &&
    UNITS.includes(m.unit as LengthUnit) &&
    ['pending', 'ready', 'failed'].includes(m.status as string) &&
    typeof m.createdAt === 'string'
  )
}

type Upload = { url: string; fields: Record<string, string> }

function isUpload(v: unknown): v is Upload {
  const u = v as { url?: unknown; fields?: unknown } | null
  return (
    typeof u === 'object' &&
    u !== null &&
    typeof u.url === 'string' &&
    typeof u.fields === 'object' &&
    u.fields !== null &&
    Object.values(u.fields).every((x) => typeof x === 'string')
  )
}

export function createModelsClient(deps: { fetch?: typeof fetch } = {}) {
  const doFetch = deps.fetch ?? ((input, init) => fetch(input, init))

  // One call to our own API. Never throws: a bad answer comes back as a Fail.
  async function call(path: string, init: RequestInit = {}): Promise<{ ok: true; body: unknown } | Fail> {
    try {
      const res = await doFetch('/api/models' + path, { ...init, credentials: 'same-origin' })
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) return fail(reasonFor(res.status, body))
      return { ok: true, body }
    } catch {
      return fail('failed')
    }
  }

  function json(method: string, data: unknown): RequestInit {
    return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
  }

  async function oneModel(path: string, init: RequestInit): Promise<{ ok: true; model: SavedModel } | Fail> {
    const r = await call(path, init)
    if (!r.ok) return r
    const model = (r.body as { model?: unknown } | null)?.model
    if (!isModel(model)) return fail('failed')
    return { ok: true, model }
  }

  const path = (id: string) => '/' + encodeURIComponent(id)

  async function remove(id: string): Promise<{ ok: true } | Fail> {
    const r = await call(path(id), { method: 'DELETE' })
    if (!r.ok) return r
    return { ok: true }
  }

  return {
    async list(): Promise<{ ok: true; models: SavedModel[] } | Fail> {
      const r = await call('')
      if (!r.ok) return r
      const models = (r.body as { models?: unknown } | null)?.models
      if (!Array.isArray(models) || !models.every(isModel)) return fail('failed')
      return { ok: true, models }
    },

    // Only this call sends a file anywhere. Row first, then the file straight to S3, then complete.
    async save(file: File, opts: { name: string; unit: LengthUnit }): Promise<{ ok: true; model: SavedModel } | Fail> {
      const v = validateUpload([file])
      if (!v.ok) {
        if (/large|limited/.test(v.error)) return fail('too_large', v.error)
        return fail('failed', v.error)
      }
      const created = await call('', json('POST', { name: opts.name, extension: v.extension, sizeBytes: file.size, unit: opts.unit }))
      if (!created.ok) return created
      const body = created.body as { model?: unknown; upload?: unknown } | null
      if (!isModel(body?.model) || !isUpload(body.upload)) {
        const id = (body?.model as { id?: unknown } | undefined)?.id
        if (typeof id === 'string') await remove(id)
        return fail('failed')
      }
      const id = body.model.id
      const upload = body.upload
      // the row would hold a slot, so any failure after this point gives it back
      let failure: Fail | null = null
      if (!isBucketUrl(upload.url)) failure = fail('failed')
      if (failure === null) {
        try {
          const form = new FormData()
          for (const key of Object.keys(upload.fields)) form.append(key, upload.fields[key]!)
          form.append('file', file)
          const sent = await doFetch(upload.url, { method: 'POST', body: form, credentials: 'omit' })
          if (!sent.ok) failure = fail('failed', 'The upload did not go through. Please try again.')
        } catch {
          failure = fail('failed', 'The upload did not go through. Please try again.')
        }
      }
      if (failure === null) {
        const done = await oneModel(path(id) + '/complete', { method: 'POST' })
        if (done.ok) return done
        failure = done
      }
      await remove(id)
      return failure
    },

    // The model comes from the list, so its name, unit and extension are already known.
    async open(model: SavedModel): Promise<{ ok: true; blob: Blob; name: string; unit: LengthUnit; extension: string } | Fail> {
      const r = await call(path(model.id) + '/file')
      if (!r.ok) return r
      const url = (r.body as { url?: unknown } | null)?.url
      if (typeof url !== 'string' || !isBucketUrl(url)) return fail('failed')
      try {
        const res = await doFetch(url, { credentials: 'omit' })
        if (!res.ok || Number(res.headers.get('content-length')) > MAX_FILE_BYTES) {
          return fail('failed', 'The file could not be downloaded. Please try again.')
        }
        const blob = await res.blob()
        if (blob.size > MAX_FILE_BYTES || blob.size !== model.sizeBytes) {
          return fail('failed', 'The file could not be downloaded. Please try again.')
        }
        return { ok: true, blob, name: model.name, unit: model.unit, extension: model.extension }
      } catch {
        return fail('failed', 'The file could not be downloaded. Please try again.')
      }
    },

    rename: (id: string, name: string) => oneModel(path(id), json('PATCH', { name })),
    setUnit: (id: string, unit: LengthUnit) => oneModel(path(id), json('PATCH', { unit })),
    remove,
  }
}
