import { readCapped } from './authRequest.js'
import { isModelId, parseCreateBody, parsePatchBody } from './modelsInput.js'
import { modelsSegments } from './modelsPath.js'
import type { ModelRow, ModelsStore } from './modelsStore.js'
import { createDownloadUrl, createUpload, objectMatchesRow, type S3Port } from './presign.js'
import { isAllowedRequestOrigin } from './origin.js'

const MAX_JSON_BYTES = 4 * 1024

export type ModelsDeps = {
  baseUrl: string
  getUserId: (request: Request) => Promise<string | null>
  store: ModelsStore
  s3: S3Port | null
  allow: (userId: string, action: string) => boolean | Promise<boolean>
  newId?: () => string
}

type Route = { methods: string[]; action: Record<string, string>; id: boolean }

function reply(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  const headers = { 'Cache-Control': 'no-store', ...extra }
  if (status === 204) {
    return new Response(null, { status, headers })
  }
  return Response.json(body, { status, headers })
}

const notFound = () => reply({ error: 'Not found' }, 404)
const failed = () => reply({ error: 'Something went wrong' }, 500)

// What the browser may see: no user id and no storage key.
function publicModel(row: ModelRow) {
  return {
    id: row.id,
    name: row.name,
    extension: row.extension,
    sizeBytes: row.sizeBytes,
    unit: row.unit,
    status: row.status,
    createdAt: row.createdAt,
    uploadedAt: row.uploadedAt,
    updatedAt: row.updatedAt,
  }
}

// Which actions exist per path shape: [] (collection), [id], [id, 'complete'], [id, 'file']
function routeFor(segments: string[]): Route | null {
  if (segments.length === 0) {
    return { methods: ['GET', 'POST'], action: { GET: 'list', POST: 'create' }, id: false }
  }
  if (!isModelId(segments[0])) {
    return null
  }
  if (segments.length === 1) {
    return { methods: ['PATCH', 'DELETE'], action: { PATCH: 'update', DELETE: 'delete' }, id: true }
  }
  if (segments.length === 2 && segments[1] === 'complete') {
    return { methods: ['POST'], action: { POST: 'complete' }, id: true }
  }
  if (segments.length === 2 && segments[1] === 'file') {
    return { methods: ['GET'], action: { GET: 'download' }, id: true }
  }
  return null
}

async function readJson(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const bytes = await readCapped(request.body, MAX_JSON_BYTES)
  if (bytes === null) {
    return { ok: false, response: reply({ error: 'The request is too large' }, 413) }
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) }
  } catch {
    return { ok: false, response: reply({ error: 'The request is not valid JSON' }, 400) }
  }
}

export function createModelsHandler(deps: ModelsDeps): (request: Request) => Promise<Response> {
  const { store, s3 } = deps
  const newId = deps.newId ?? (() => crypto.randomUUID())

  async function run(request: Request, userId: string, action: string, id: string, s3: S3Port): Promise<Response> {
    if (action === 'list') {
      return reply({ models: (await store.list(userId)).map(publicModel) }, 200)
    }
    if (action === 'create') {
      const json = await readJson(request)
      if (!json.ok) {
        return json.response
      }
      const parsed = parseCreateBody(json.value)
      if (!parsed.ok) {
        return reply({ error: parsed.error }, 400)
      }
      const created = await store.insertPending({ userId, id: newId(), ...parsed.value })
      if (!created.ok) {
        return reply({ error: 'You can save up to 5 models. Delete one to make room.', code: 'model_limit' }, 409)
      }
      try {
        const upload = await createUpload(s3, created.model)
        return reply({ model: publicModel(created.model), upload }, 201)
      } catch (error) {
        // no upload was issued, so give the slot back
        await store.remove(userId, created.model.id).catch(() => {})
        throw error
      }
    }
    if (action === 'update') {
      const json = await readJson(request)
      if (!json.ok) {
        return json.response
      }
      const parsed = parsePatchBody(json.value)
      if (!parsed.ok) {
        return reply({ error: parsed.error }, 400)
      }
      const updated = await store.update(userId, id, parsed.value)
      if (updated === null) {
        return notFound()
      }
      return reply({ model: publicModel(updated) }, 200)
    }

    const row = await store.getOwned(userId, id)
    if (row === null) {
      return notFound()
    }
    if (action === 'delete') {
      // object first: if it fails the row stays, and deleting a missing object is fine
      await s3.delete(row.storageKey)
      await store.remove(userId, id)
      return reply(null, 204)
    }
    if (action === 'download') {
      if (row.status !== 'ready') {
        return reply({ error: 'This model is not ready' }, 409)
      }
      return reply({ url: await createDownloadUrl(s3, row) }, 200)
    }
    // complete
    if (row.status !== 'pending') {
      return reply({ error: 'This upload is already finished' }, 409)
    }
    if (await objectMatchesRow(s3, row)) {
      const ready = await store.markReady(userId, id)
      if (ready === null) {
        return reply({ error: 'This upload is already finished' }, 409)
      }
      return reply({ model: publicModel(ready) }, 200)
    }
    // storage faults throw above; here the object is really missing or wrong, so it must not stay
    // object first: if the delete throws, the row stays pending and the client can retry
    await s3.delete(row.storageKey)
    if ((await store.markFailed(userId, id)) === null) {
      return reply({ error: 'This upload is already finished' }, 409)
    }
    return reply({ error: 'The uploaded file does not match what was announced' }, 422)
  }

  return async (request) => {
    const segments = modelsSegments(request.url)
    const route = segments && routeFor(segments)
    if (!segments || !route) {
      return notFound()
    }
    const method = request.method.toUpperCase()
    if (!route.methods.includes(method)) {
      return reply({ error: 'Method not allowed' }, 405, { Allow: route.methods.join(', ') })
    }
    if (!isAllowedRequestOrigin(method, request.headers, deps.baseUrl)) {
      return reply({ error: 'Forbidden' }, 403)
    }
    const action = route.action[method]!
    try {
      const userId = await deps.getUserId(request)
      if (userId === null || userId === '') {
        return reply({ error: 'Sign in to save models' }, 401)
      }
      if (s3 === null) {
        return reply({ error: 'Saved models are not available right now' }, 503)
      }
      let allowed = false
      try {
        allowed = await deps.allow(userId, action)
      } catch {
        // fail closed
        return reply({ error: 'Please try again in a moment' }, 503)
      }
      if (!allowed) {
        return reply({ error: 'Too many requests. Please try again later.' }, 429, { 'Retry-After': '60' })
      }
      let id = ''
      if (route.id) {
        id = segments[0]!.toLowerCase()
      }
      return await run(request, userId, action, id, s3)
    } catch (error) {
      // the error text can hold hostnames or connection details, so only its type is logged
      let kind = 'unknown'
      if (error instanceof Error) {
        kind = error.name
      }
      console.error('models request failed:', action, kind)
      return failed()
    }
  }
}
