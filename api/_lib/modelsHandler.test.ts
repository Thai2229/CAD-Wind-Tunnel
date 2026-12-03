import { describe, expect, it } from 'vitest'
import { fakeS3, fakeStore } from './modelsFakes'
import { createModelsHandler } from './modelsHandler'

const BASE = 'https://app.test'
const A = 'user-a'
const B = 'user-b'
const ID1 = '11111111-1111-4111-8111-111111111111'
const ID2 = '22222222-2222-4222-8222-222222222222'
const body = { name: 'Wing', extension: '.stl', sizeBytes: 1000, unit: 'mm' }

function setup(opts: { storage?: boolean; allow?: (userId: string, action: string) => boolean | Promise<boolean>; limit?: number } = {}) {
  const st = fakeStore(opts.limit)
  const s3 = fakeS3()
  const ids = [ID1, ID2, '33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555', '66666666-6666-4666-8666-666666666666']
  let n = 0
  const allowed: { userId: string; action: string }[] = []
  const handler = createModelsHandler({
    baseUrl: BASE,
    // the session lookup is faked with a header; the real one reads the Better Auth cookie
    getUserId: async (r) => r.headers.get('x-test-user'),
    store: st.store,
    s3: opts.storage === false ? null : s3.s3,
    allow: async (userId, action) => {
      allowed.push({ userId, action })
      return opts.allow ? opts.allow(userId, action) : true
    },
    newId: () => ids[n++ % ids.length]!,
  })
  function call(method: string, path: string, o: { user?: string | null; body?: unknown; origin?: string | null; raw?: string; headers?: Record<string, string> } = {}) {
    const headers = new Headers(o.headers)
    if (o.user !== null) {
      headers.set('x-test-user', o.user ?? A)
    }
    if (o.origin !== null && method !== 'GET') {
      headers.set('origin', o.origin ?? BASE)
    }
    let payload: string | undefined
    if (o.raw !== undefined) {
      payload = o.raw
    } else if (o.body !== undefined) {
      payload = JSON.stringify(o.body)
    }
    if (payload !== undefined) {
      headers.set('content-type', 'application/json')
    }
    return handler(new Request(BASE + path, { method, headers, body: payload }))
  }
  async function create(user = A, b: unknown = body) {
    const res = await call('POST', '/api/models', { user, body: b })
    return { res, json: (await res.json()) as any }
  }
  return { ...st, s3, call, create, allowed }
}

describe('POST /api/models', () => {
  it('creates a pending row and returns the model plus a presigned upload', async () => {
    const t = setup()
    const { res, json } = await t.create()
    expect(res.status).toBe(201)
    expect(json.model).toMatchObject({ id: ID1, name: 'Wing', extension: '.stl', sizeBytes: 1000, unit: 'mm', status: 'pending' })
    expect(json.upload.url).toBe('https://bucket.test/')
    expect(json.upload.fields.key).toBe(`users/${A}/${ID1}.stl`)
    expect(t.rows).toHaveLength(1)
  })

  it('builds the key on the server from session user, new id and extension; the name never reaches S3', async () => {
    const t = setup()
    await t.create(A, { ...body, name: '../../users/user-b/evil\\name' })
    const args = t.s3.ops('presignPost')[0]!.args as { key: string }
    expect(args.key).toBe(`users/${A}/${ID1}.stl`)
    expect(JSON.stringify(t.s3.calls)).not.toContain('evil')
  })

  it('takes the user id from the session, and rejects one in the body', async () => {
    const t = setup()
    const { res } = await t.create(A, { ...body, userId: B })
    expect(res.status).toBe(400)
    expect(t.rows).toHaveLength(0)
    await t.create(A)
    expect(t.rows[0]!.userId).toBe(A)
  })

  it.each([
    ['unknown extension', { ...body, extension: '.exe' }],
    ['too big', { ...body, sizeBytes: 50 * 1024 * 1024 + 1 }],
    ['STEP over 20 MB', { ...body, extension: '.step', sizeBytes: 20 * 1024 * 1024 + 1 }],
    ['control char in name', { ...body, name: 'a\u0000b' }],
    ['bad unit', { ...body, unit: 'ft' }],
    ['empty object', {}],
  ])('answers 400 for %s and stores nothing', async (_n, b) => {
    const t = setup()
    const { res, json } = await t.create(A, b)
    expect(res.status).toBe(400)
    expect(typeof json.error).toBe('string')
    expect(t.rows).toHaveLength(0)
    expect(t.s3.calls).toHaveLength(0)
  })

  it('answers 400 for invalid JSON and 413 for a body over 4 KB', async () => {
    const t = setup()
    expect((await t.call('POST', '/api/models', { raw: '{nope' })).status).toBe(400)
    expect((await t.call('POST', '/api/models', { raw: JSON.stringify({ ...body, name: 'x'.repeat(5000) }) })).status).toBe(413)
    expect(t.rows).toHaveLength(0)
  })

  it('answers 409 with a clear limit error on the 6th model, and issues no upload', async () => {
    const t = setup()
    for (let i = 0; i < 5; i++) {
      expect((await t.create()).res.status).toBe(201)
    }
    const calls = t.s3.calls.length
    const { res, json } = await t.create()
    expect(res.status).toBe(409)
    expect(json.error).toMatch(/limit|5/i)
    expect(json.code).toBe('model_limit')
    expect(t.s3.calls).toHaveLength(calls)
    expect(t.rows).toHaveLength(5)
  })

  it('counts per user: user B can still save when A is full', async () => {
    const t = setup()
    for (let i = 0; i < 5; i++) await t.create(A)
    expect((await t.create(B)).res.status).toBe(201)
  })

  it('removes the pending row if the upload cannot be signed, so no slot is lost', async () => {
    const t = setup()
    t.s3.s3.presignPost = async () => {
      throw new Error('kms exploded')
    }
    const { res, json } = await t.create()
    expect(res.status).toBe(500)
    expect(JSON.stringify(json)).not.toContain('kms')
    expect(t.rows).toHaveLength(0)
  })
})

describe('GET /api/models', () => {
  it('lists only the caller rows, without user id or storage key', async () => {
    const t = setup()
    await t.create(A)
    await t.create(B)
    const res = await t.call('GET', '/api/models', { user: A })
    expect(res.status).toBe(200)
    const json = (await res.json()) as { models: Record<string, unknown>[] }
    expect(json.models).toHaveLength(1)
    const text = JSON.stringify(json)
    expect(text).not.toContain('storageKey')
    expect(text).not.toContain('storage_key')
    expect(text).not.toContain('users/')
    expect(text).not.toContain('userId')
    expect(text).not.toContain(A)
  })
  it('returns an empty list for a new user', async () => {
    const t = setup()
    const res = await t.call('GET', '/api/models', { user: A })
    expect(await res.json()).toEqual({ models: [] })
  })
})

describe('POST /api/models/:id/complete', () => {
  it('marks the row ready when the object size matches', async () => {
    const t = setup()
    await t.create()
    t.s3.objects.set(`users/${A}/${ID1}.stl`, { sizeBytes: 1000, contentType: 'model/stl' })
    const res = await t.call('POST', `/api/models/${ID1}/complete`)
    expect(res.status).toBe(200)
    expect(((await res.json()) as any).model.status).toBe('ready')
    expect(t.rows[0]!.status).toBe('ready')
    expect(t.s3.ops('delete')).toHaveLength(0)
  })

  it('works through the vercel rewrite form too', async () => {
    const t = setup()
    await t.create()
    t.s3.objects.set(`users/${A}/${ID1}.stl`, { sizeBytes: 1000, contentType: 'model/stl' })
    const res = await t.call('POST', `/api/models?__p=${ID1}%2Fcomplete`)
    expect(res.status).toBe(200)
  })

  it.each([
    ['size differs', { sizeBytes: 999 }],
    ['object is bigger', { sizeBytes: 1001 }],
    ['object is missing', null],
  ])('marks failed and deletes the object when %s', async (_n, obj) => {
    const t = setup()
    await t.create()
    const key = `users/${A}/${ID1}.stl`
    if (obj) {
      t.s3.objects.set(key, obj)
    }
    const res = await t.call('POST', `/api/models/${ID1}/complete`)
    expect(res.status).toBe(422)
    expect(t.rows[0]!.status).toBe('failed')
    expect(t.s3.ops('delete').map((c) => c.args.key)).toEqual([key])
    expect(t.s3.objects.has(key)).toBe(false)
  })

  it('deletes the object before marking the row failed', async () => {
    const t = setup()
    await t.create()
    const order: string[] = []
    const del = t.s3.s3.delete
    t.s3.s3.delete = async (k) => {
      order.push('s3')
      return del(k)
    }
    const mark = t.store.markFailed
    t.store.markFailed = async (u, i) => {
      order.push('db')
      return mark(u, i)
    }
    await t.call('POST', `/api/models/${ID1}/complete`)
    expect(order).toEqual(['s3', 'db'])
  })

  it('leaves the row pending and answers a generic 500 when the object cannot be deleted after a failed check', async () => {
    const t = setup()
    await t.create()
    t.s3.failing.add('delete')
    const res = await t.call('POST', `/api/models/${ID1}/complete`)
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret-host')
    expect(t.rows[0]!.status).toBe('pending')
  })

  it('leaves the row pending and answers a generic 500 when storage is unreachable', async () => {
    const t = setup()
    await t.create()
    t.s3.failing.add('head')
    const res = await t.call('POST', `/api/models/${ID1}/complete`)
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret-host')
    expect(t.rows[0]!.status).toBe('pending')
  })

  it('answers 409 for a row that is already ready or failed, and never issues a second change', async () => {
    const t = setup()
    await t.create()
    t.s3.objects.set(`users/${A}/${ID1}.stl`, { sizeBytes: 1000, contentType: 'model/stl' })
    await t.call('POST', `/api/models/${ID1}/complete`)
    const again = await t.call('POST', `/api/models/${ID1}/complete`)
    expect(again.status).toBe(409)
    expect(t.rows[0]!.status).toBe('ready')
  })

  it('answers 409 and deletes nothing when the row left pending between the read and the update', async () => {
    const t = setup()
    await t.create()
    t.s3.objects.set(`users/${A}/${ID1}.stl`, { sizeBytes: 1000, contentType: 'model/stl' })
    t.store.markReady = async () => null
    const res = await t.call('POST', `/api/models/${ID1}/complete`)
    expect(res.status).toBe(409)
    expect(t.s3.ops('delete')).toHaveLength(0)
  })

  it('does not accept a request body that changes anything', async () => {
    const t = setup()
    await t.create()
    t.s3.objects.set(`users/${A}/${ID1}.stl`, { sizeBytes: 1000, contentType: 'model/stl' })
    const res = await t.call('POST', `/api/models/${ID1}/complete`, { body: { sizeBytes: 5, status: 'ready', userId: B } })
    expect(res.status).toBeLessThan(500)
    expect(t.rows[0]!.sizeBytes).toBe(1000)
  })
})

describe('GET /api/models/:id/file', () => {
  it('returns a short presigned URL for a ready model', async () => {
    const t = setup()
    await t.create()
    t.s3.objects.set(`users/${A}/${ID1}.stl`, { sizeBytes: 1000, contentType: 'model/stl' })
    await t.call('POST', `/api/models/${ID1}/complete`)
    const res = await t.call('GET', `/api/models/${ID1}/file`)
    expect(res.status).toBe(200)
    const json = (await res.json()) as { url: string }
    expect(json.url).toContain(`users/${A}/${ID1}.stl`)
    expect(t.s3.ops('presignGet')).toHaveLength(1)
  })
  it('answers 409 and signs nothing for a pending or failed model', async () => {
    const t = setup()
    await t.create()
    expect((await t.call('GET', `/api/models/${ID1}/file`)).status).toBe(409)
    expect(t.s3.ops('presignGet')).toHaveLength(0)
  })
})

describe('PATCH /api/models/:id', () => {
  it('renames and changes the unit', async () => {
    const t = setup()
    await t.create()
    const res = await t.call('PATCH', `/api/models/${ID1}`, { body: { name: 'Renamed', unit: 'cm' } })
    expect(res.status).toBe(200)
    expect(((await res.json()) as any).model).toMatchObject({ name: 'Renamed', unit: 'cm' })
    expect(t.rows[0]).toMatchObject({ name: 'Renamed', unit: 'cm' })
  })
  it.each([{}, { status: 'ready' }, { name: 'ok', sizeBytes: 1 }, { name: 'ok', userId: B }, { name: '' }, { unit: 'ft' }])('answers 400 for %j and changes nothing', async (b) => {
    const t = setup()
    await t.create()
    const res = await t.call('PATCH', `/api/models/${ID1}`, { body: b })
    expect(res.status).toBe(400)
    expect(t.rows[0]).toMatchObject({ name: 'Wing', unit: 'mm', status: 'pending' })
  })
})

describe('DELETE /api/models/:id', () => {
  it('removes the object first, then the row, and frees the slot', async () => {
    const t = setup()
    await t.create()
    const order: string[] = []
    const del = t.s3.s3.delete
    t.s3.s3.delete = async (k) => {
      order.push('s3')
      return del(k)
    }
    const remove = t.store.remove
    t.store.remove = async (u, i) => {
      order.push('db')
      return remove(u, i)
    }
    const res = await t.call('DELETE', `/api/models/${ID1}`)
    expect(res.status).toBe(204)
    expect(order).toEqual(['s3', 'db'])
    expect(t.rows).toHaveLength(0)
  })
  it('also removes a stuck pending row that never uploaded (deleting a missing object is fine)', async () => {
    const t = setup()
    for (let i = 0; i < 5; i++) await t.create()
    expect((await t.call('DELETE', `/api/models/${ID1}`)).status).toBe(204)
    expect((await t.create()).res.status).toBe(201)
  })
  it('keeps the row and answers a generic 500 when the object cannot be deleted', async () => {
    const t = setup()
    await t.create()
    t.s3.failing.add('delete')
    const res = await t.call('DELETE', `/api/models/${ID1}`)
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret-host')
    expect(t.rows).toHaveLength(1)
  })
})

describe('user B gets 404 on every route of user A', () => {
  const routes: [string, (id: string) => string, unknown][] = [
    ['POST', (id) => `/api/models/${id}/complete`, undefined],
    ['GET', (id) => `/api/models/${id}/file`, undefined],
    ['PATCH', (id) => `/api/models/${id}`, { name: 'hijack' }],
    ['DELETE', (id) => `/api/models/${id}`, undefined],
  ]
  it.each(routes)('%s %#', async (method, path, b) => {
    const t = setup()
    await t.create(A)
    t.s3.objects.set(`users/${A}/${ID1}.stl`, { sizeBytes: 1000, contentType: 'model/stl' })
    const before = t.s3.calls.length
    const res = await t.call(method, path(ID1), { user: B, body: b })
    expect(res.status).toBe(404)
    // the same answer as for an id that does not exist, so ids cannot be probed
    const missing = await t.call(method, path(ID2), { user: B, body: b })
    expect(missing.status).toBe(404)
    expect(await res.text()).toBe(await missing.text())
    expect(t.s3.calls).toHaveLength(before)
    expect(t.rows[0]).toMatchObject({ userId: A, name: 'Wing', status: 'pending' })
    expect(t.s3.objects.has(`users/${A}/${ID1}.stl`)).toBe(true)
  })
  it('does not show A models in B list', async () => {
    const t = setup()
    await t.create(A)
    const res = await t.call('GET', '/api/models', { user: B })
    expect(await res.json()).toEqual({ models: [] })
  })
})

describe('shared route rules', () => {
  const all: [string, string, unknown][] = [
    ['GET', '/api/models', undefined],
    ['POST', '/api/models', body],
    ['POST', `/api/models/${ID1}/complete`, undefined],
    ['GET', `/api/models/${ID1}/file`, undefined],
    ['PATCH', `/api/models/${ID1}`, { name: 'n' }],
    ['DELETE', `/api/models/${ID1}`, undefined],
  ]

  it.each(all)('%s %s answers 401 without a session and does nothing', async (method, path, b) => {
    const t = setup()
    const res = await t.call(method, path, { user: null, body: b })
    expect(res.status).toBe(401)
    expect(t.calls).toEqual([])
    expect(t.s3.calls).toHaveLength(0)
  })

  it.each(all.filter(([m]) => m !== 'GET'))('%s %s answers 403 for a foreign or missing Origin, before any work', async (method, path, b) => {
    const t = setup()
    for (const origin of ['https://evil.test', null]) {
      const res = await t.call(method, path, { origin, body: b })
      expect(res.status).toBe(403)
    }
    expect(t.calls).toEqual([])
    expect(t.s3.calls).toHaveLength(0)
  })

  it('accepts a mutating request with no Origin only when Sec-Fetch-Site is same-origin', async () => {
    const t = setup()
    const res = await t.call('POST', '/api/models', { origin: null, body, headers: { 'sec-fetch-site': 'same-origin' } })
    expect(res.status).toBe(201)
  })

  it('checks Origin before the session, so a cross-site request learns nothing', async () => {
    const t = setup()
    const res = await t.call('POST', '/api/models', { user: null, origin: 'https://evil.test', body })
    expect(res.status).toBe(403)
  })

  it.each(all)('%s %s sends Cache-Control: no-store on success and on errors', async (method, path, b) => {
    const t = setup()
    await t.create()
    for (const res of [
      await t.call(method, path, { body: b }),
      await t.call(method, path, { user: null, body: b }),
      await t.call(method, path.replace(ID1, ID2), { user: B, body: b }),
    ]) {
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
  })

  it('never sets CORS allow-origin', async () => {
    const t = setup()
    const res = await t.call('GET', '/api/models')
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
  })

  it.each(['/api/models/not-a-uuid', "/api/models/1'or'1'='1/file", `/api/models/${ID1}/other`, `/api/models/${ID1}/file/extra`, '/api/models?__p=..%2Fauth'])('answers 404 for %s', async (p) => {
    const t = setup()
    for (const method of ['GET', 'PATCH', 'DELETE']) {
      const res = await t.call(method, p, { body: method === 'PATCH' ? { name: 'x' } : undefined })
      expect(res.status).toBe(404)
    }
    expect(t.calls.filter((c) => c !== 'list')).toEqual([])
  })

  it('validates the id as a UUID before querying', async () => {
    const t = setup()
    await t.call('DELETE', '/api/models/not-a-uuid')
    expect(t.calls).toEqual([])
  })

  it('answers 405 with Allow for a wrong method', async () => {
    const t = setup()
    const res = await t.call('PUT', '/api/models')
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBeTruthy()
    expect((await t.call('DELETE', '/api/models')).status).toBe(405)
    expect((await t.call('GET', `/api/models/${ID1}/complete`)).status).toBe(405)
  })

  it('answers 500 with a generic body when the store throws, never leaking the message', async () => {
    const t = setup()
    t.store.list = async () => {
      throw new Error('relation "models" does not exist; password=hunter2')
    }
    const res = await t.call('GET', '/api/models')
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(text).not.toContain('hunter2')
    expect(text).not.toContain('relation')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('never puts presigned data or file names in thrown logs (handler logs only ids and statuses)', async () => {
    const t = setup()
    const seen: string[] = []
    const orig = { log: console.log, error: console.error, warn: console.warn, info: console.info }
    const grab = (...a: unknown[]) => void seen.push(a.map(String).join(' '))
    console.log = console.error = console.warn = console.info = grab
    try {
      await t.create(A, { ...body, name: 'Secret Prototype' })
      t.s3.failing.add('head')
      await t.call('POST', `/api/models/${ID1}/complete`)
    } finally {
      Object.assign(console, orig)
    }
    const text = seen.join('\n')
    expect(text).not.toContain('Secret Prototype')
    expect(text).not.toContain('fake-policy')
    expect(text).not.toContain('sig=fake')
  })
})

describe('rate limit hook', () => {
  it('calls allow with the session user and a per-route action', async () => {
    const t = setup()
    await t.create()
    await t.call('GET', '/api/models')
    await t.call('GET', `/api/models/${ID1}/file`)
    await t.call('POST', `/api/models/${ID1}/complete`)
    await t.call('PATCH', `/api/models/${ID1}`, { body: { name: 'x' } })
    await t.call('DELETE', `/api/models/${ID1}`)
    expect(t.allowed.every((a) => a.userId === A)).toBe(true)
    expect(t.allowed.map((a) => a.action)).toEqual(['create', 'list', 'download', 'complete', 'update', 'delete'])
  })
  it('answers 429 and does no work when refused', async () => {
    const t = setup({ allow: () => false })
    const res = await t.create()
    expect(res.res.status).toBe(429)
    expect(res.res.headers.get('retry-after')).toBeTruthy()
    expect(t.rows).toHaveLength(0)
    expect(t.s3.calls).toHaveLength(0)
  })
  it('fails closed (503, no work) when the limiter itself throws', async () => {
    const t = setup({
      allow: () => {
        throw new Error('db down')
      },
    })
    const res = await t.call('GET', '/api/models')
    expect(res.status).toBe(503)
    expect(t.calls).toEqual([])
  })
  it('is not consulted for unauthenticated requests', async () => {
    const t = setup()
    await t.call('GET', '/api/models', { user: null })
    expect(t.allowed).toHaveLength(0)
  })
})

describe('storage not configured', () => {
  it.each([
    ['GET', '/api/models', undefined],
    ['POST', '/api/models', body],
    ['POST', `/api/models/${ID1}/complete`, undefined],
    ['GET', `/api/models/${ID1}/file`, undefined],
    ['PATCH', `/api/models/${ID1}`, { name: 'n' }],
    ['DELETE', `/api/models/${ID1}`, undefined],
  ])('%s %s answers a clear 503 and touches nothing', async (method, path, b) => {
    const t = setup({ storage: false })
    const res = await t.call(method, path, { body: b })
    expect(res.status).toBe(503)
    expect(((await res.json()) as any).error).toMatch(/not available|not set up|not configured/i)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(t.calls).toEqual([])
  })
  it('still answers 401 first to a signed-out caller', async () => {
    const t = setup({ storage: false })
    expect((await t.call('GET', '/api/models', { user: null })).status).toBe(401)
  })
})
