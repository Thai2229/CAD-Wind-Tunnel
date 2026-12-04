import { describe, expect, it } from 'vitest'
import { createModelsClient } from './modelsClient'
import type { SavedModel } from './modelsView'

type Call = { url: string; init: RequestInit | undefined }
type Step = Response | Error

const SECRET = 'SERVER-TEXT-DO-NOT-ECHO'
const row = { id: 'm1', name: 'Wing', extension: '.stl', sizeBytes: 4, unit: 'mm', status: 'ready', createdAt: '2026-01-02T00:00:00Z' }
const upload = { url: 'https://cad-wind-tunnel-staging.s3.us-east-2.amazonaws.com/', fields: { key: 'users/u/m1.stl', policy: 'p', 'Content-Type': 'model/stl' } }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

// Answers each request in order and records it. Running out of answers fails the test.
function fakeFetch(steps: Step[]) {
  const calls: Call[] = []
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init })
    const step = steps.shift()
    if (!step) throw new Error('unexpected request ' + String(url))
    if (step instanceof Error) throw step
    return step
  }) as typeof fetch
  return { f, calls }
}

const file = () => new File([new Uint8Array([1, 2, 3, 4])], 'wing.stl')

describe('createModelsClient list', () => {
  it('GETs /api/models with same-origin cookies and returns the models', async () => {
    const { f, calls } = fakeFetch([json({ models: [row] })])
    const r = await createModelsClient({ fetch: f }).list()
    expect(r).toEqual({ ok: true, models: [row] })
    expect(calls[0]!.url).toBe('/api/models')
    expect(calls[0]!.init?.credentials).toBe('same-origin')
    expect(calls[0]!.init?.method ?? 'GET').toBe('GET')
  })
  it('treats a bad body as failed', async () => {
    const { f } = fakeFetch([json({ nope: 1 })])
    const r = await createModelsClient({ fetch: f }).list()
    expect(r).toMatchObject({ ok: false, reason: 'failed' })
  })
})

describe('createModelsClient error mapping', () => {
  const cases: [number, unknown, string][] = [
    [401, { error: SECRET }, 'signed_out'],
    [404, { error: SECRET }, 'not_found'],
    [409, { code: 'model_limit', error: SECRET }, 'limit'],
    [409, { code: 'other', error: SECRET }, 'failed'],
    [413, { error: SECRET }, 'too_large'],
    [422, { error: SECRET }, 'failed'],
    [429, { error: SECRET }, 'rate_limited'],
    [503, { error: SECRET }, 'unavailable'],
    [500, { error: SECRET }, 'failed'],
    [400, { error: SECRET }, 'failed'],
  ]
  it.each(cases)('list: %i %j -> %s with a friendly message that does not echo the server', async (status, body, reason) => {
    const { f } = fakeFetch([json(body, status)])
    const r = await createModelsClient({ fetch: f }).list()
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.reason).toBe(reason)
    expect(r.message.length).toBeGreaterThan(5)
    expect(r.message).not.toContain(SECRET)
  })
  it('maps a network error to failed without echoing its text', async () => {
    const { f } = fakeFetch([new Error(SECRET)])
    const r = await createModelsClient({ fetch: f }).list()
    expect(r).toMatchObject({ ok: false, reason: 'failed' })
    if (!r.ok) expect(r.message).not.toContain(SECRET)
  })
  it('maps a non-JSON error body without throwing', async () => {
    const { f } = fakeFetch([new Response('<html>' + SECRET + '</html>', { status: 503 })])
    const r = await createModelsClient({ fetch: f }).list()
    expect(r).toMatchObject({ ok: false, reason: 'unavailable' })
  })
})

describe('createModelsClient save', () => {
  it('creates the row, uploads fields then file last without cookies, then completes', async () => {
    const { f, calls } = fakeFetch([
      json({ model: { ...row, status: 'pending' }, upload }, 201),
      new Response(null, { status: 204 }),
      json({ model: row }),
    ])
    const r = await createModelsClient({ fetch: f }).save(file(), { name: 'Wing', unit: 'mm' })
    expect(r).toEqual({ ok: true, model: row })
    expect(calls).toHaveLength(3)

    expect(calls[0]!.url).toBe('/api/models')
    expect(calls[0]!.init?.method).toBe('POST')
    expect(calls[0]!.init?.credentials).toBe('same-origin')
    expect(new Headers(calls[0]!.init?.headers).get('content-type')).toBe('application/json')
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ name: 'Wing', extension: '.stl', sizeBytes: 4, unit: 'mm' })

    expect(calls[1]!.url).toBe(upload.url)
    expect(calls[1]!.init?.method).toBe('POST')
    expect(calls[1]!.init?.credentials).toBe('omit')
    const form = calls[1]!.init?.body as FormData
    expect(form).toBeInstanceOf(FormData)
    const keys = [...form.keys()]
    expect(keys).toEqual([...Object.keys(upload.fields), 'file'])
    expect(keys[keys.length - 1]).toBe('file')
    expect(form.get('key')).toBe('users/u/m1.stl')
    expect(form.get('file')).toBeInstanceOf(Blob)

    expect(calls[2]!.url).toBe('/api/models/m1/complete')
    expect(calls[2]!.init?.method).toBe('POST')
    expect(calls[2]!.init?.credentials).toBe('same-origin')
  })

  it('lowercases the extension from the file name', async () => {
    const { f, calls } = fakeFetch([json({ model: row, upload }, 201), new Response(null, { status: 204 }), json({ model: row })])
    await createModelsClient({ fetch: f }).save(new File([new Uint8Array(4)], 'WING.STL'), { name: 'Wing', unit: 'mm' })
    expect(JSON.parse(String(calls[0]!.init?.body)).extension).toBe('.stl')
  })

  it('does not call complete until the upload has returned', async () => {
    const order: string[] = []
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    const f = (async (url: string | URL | Request) => {
      const u = String(url)
      order.push(u)
      if (u === '/api/models') return json({ model: row, upload }, 201)
      if (u === upload.url) {
        await gate
        return new Response(null, { status: 204 })
      }
      return json({ model: row })
    }) as typeof fetch
    const p = createModelsClient({ fetch: f }).save(file(), { name: 'Wing', unit: 'mm' })
    await new Promise((r) => setTimeout(r, 10))
    expect(order).toEqual(['/api/models', upload.url])
    release()
    await p
    expect(order[2]).toBe('/api/models/m1/complete')
  })

  it('reports limit on 409 model_limit and makes no upload', async () => {
    const { f, calls } = fakeFetch([json({ code: 'model_limit' }, 409)])
    const r = await createModelsClient({ fetch: f }).save(file(), { name: 'Wing', unit: 'mm' })
    expect(r).toMatchObject({ ok: false, reason: 'limit' })
    expect(calls).toHaveLength(1)
  })

  it.each([
    [401, 'signed_out'],
    [413, 'too_large'],
    [429, 'rate_limited'],
    [503, 'unavailable'],
  ])('create answering %i reports %s and tries no delete', async (status, reason) => {
    const { f, calls } = fakeFetch([json({ error: SECRET }, status)])
    const r = await createModelsClient({ fetch: f }).save(file(), { name: 'Wing', unit: 'mm' })
    expect(r).toMatchObject({ ok: false, reason })
    expect(calls).toHaveLength(1)
  })

  it('deletes the row when the S3 upload is refused and reports failed', async () => {
    const { f, calls } = fakeFetch([
      json({ model: row, upload }, 201),
      new Response('<Error>' + SECRET + '</Error>', { status: 403 }),
      new Response(null, { status: 204 }),
    ])
    const r = await createModelsClient({ fetch: f }).save(file(), { name: 'Wing', unit: 'mm' })
    expect(r).toMatchObject({ ok: false, reason: 'failed' })
    if (!r.ok) expect(r.message).not.toContain(SECRET)
    expect(calls).toHaveLength(3)
    expect(calls[2]!.url).toBe('/api/models/m1')
    expect(calls[2]!.init?.method).toBe('DELETE')
    expect(calls[2]!.init?.credentials).toBe('same-origin')
  })

  it('deletes the row when the upload throws (network down)', async () => {
    const { f, calls } = fakeFetch([json({ model: row, upload }, 201), new Error('offline'), new Response(null, { status: 204 })])
    const r = await createModelsClient({ fetch: f }).save(file(), { name: 'Wing', unit: 'mm' })
    expect(r).toMatchObject({ ok: false, reason: 'failed' })
    expect(calls[2]!.init?.method).toBe('DELETE')
  })

  it('deletes the row when complete answers 422 and reports failed', async () => {
    const { f, calls } = fakeFetch([json({ model: row, upload }, 201), new Response(null, { status: 204 }), json({ error: SECRET }, 422), new Response(null, { status: 204 })])
    const r = await createModelsClient({ fetch: f }).save(file(), { name: 'Wing', unit: 'mm' })
    expect(r).toMatchObject({ ok: false, reason: 'failed' })
    expect(calls).toHaveLength(4)
    expect(calls[3]!.url).toBe('/api/models/m1')
    expect(calls[3]!.init?.method).toBe('DELETE')
  })

  it('keeps the complete failure reason (rate limited) and still tries to delete', async () => {
    const { f, calls } = fakeFetch([json({ model: row, upload }, 201), new Response(null, { status: 204 }), json({}, 429), new Response(null, { status: 204 })])
    const r = await createModelsClient({ fetch: f }).save(file(), { name: 'Wing', unit: 'mm' })
    expect(r).toMatchObject({ ok: false, reason: 'rate_limited' })
    expect(calls[3]!.init?.method).toBe('DELETE')
  })

  it('still reports the original failure when the cleanup delete also fails', async () => {
    const { f } = fakeFetch([json({ model: row, upload }, 201), new Response(null, { status: 403 }), new Error('offline')])
    const r = await createModelsClient({ fetch: f }).save(file(), { name: 'Wing', unit: 'mm' })
    expect(r).toMatchObject({ ok: false, reason: 'failed' })
  })

  it('rejects a response without an upload target and does not upload', async () => {
    const { f, calls } = fakeFetch([json({ model: row }, 201), new Response(null, { status: 204 })])
    const r = await createModelsClient({ fetch: f }).save(file(), { name: 'Wing', unit: 'mm' })
    expect(r).toMatchObject({ ok: false, reason: 'failed' })
    expect(calls.every((c) => c.url !== upload.url)).toBe(true)
  })

  describe('client-side pre-checks send no request', () => {
    const big = (name: string, size: number) => {
      const b = new File([], name)
      Object.defineProperty(b, 'size', { value: size })
      return b
    }
    it.each([
      ['over 50 MB', big('a.stl', 50 * 1024 * 1024 + 1), 'too_large'],
      ['over 20 MB STEP', big('a.step', 20 * 1024 * 1024 + 1), 'too_large'],
      ['over 20 MB IGES', big('a.igs', 20 * 1024 * 1024 + 1), 'too_large'],
      ['unknown extension', new File([new Uint8Array(4)], 'a.exe'), 'failed'],
      ['no extension', new File([new Uint8Array(4)], 'model'), 'failed'],
      ['empty file', new File([], 'a.stl'), 'failed'],
    ])('%s', async (_label, bad, reason) => {
      const { f, calls } = fakeFetch([])
      const r = await createModelsClient({ fetch: f }).save(bad, { name: 'x', unit: 'mm' })
      expect(r).toMatchObject({ ok: false, reason })
      if (!r.ok) expect(r.message.length).toBeGreaterThan(5)
      expect(calls).toHaveLength(0)
    })
    it('accepts exactly 50 MB for STL and exactly 20 MB for STEP', async () => {
      for (const [name, size] of [['a.stl', 50 * 1024 * 1024], ['a.step', 20 * 1024 * 1024]] as const) {
        const { f, calls } = fakeFetch([json({ code: 'model_limit' }, 409)])
        await createModelsClient({ fetch: f }).save(big(name, size), { name: 'x', unit: 'mm' })
        expect(calls).toHaveLength(1)
      }
    })
  })
})

describe('createModelsClient save upload url', () => {
  it('refuses an upload url outside the bucket origins, sends nothing there and frees the row', async () => {
    const evil = { ...upload, url: 'https://evil.example.com/' }
    const { f, calls } = fakeFetch([json({ model: { ...row, status: 'pending' }, upload: evil }, 201), json({}, 200)])
    const r = await createModelsClient({ fetch: f }).save(file(), { name: 'Wing', unit: 'mm' })
    expect(r).toMatchObject({ ok: false, reason: 'failed' })
    expect(calls.map((c) => c.url)).toEqual(['/api/models', '/api/models/m1'])
    expect(calls[1]!.init?.method).toBe('DELETE')
  })
})

describe('createModelsClient list rows', () => {
  it('rejects a row with an unknown extension or a bad name', async () => {
    for (const bad of [{ ...row, extension: '.exe' }, { ...row, name: 'a\nb' }]) {
      const r = await createModelsClient({ fetch: fakeFetch([json({ models: [bad] })]).f }).list()
      expect(r.ok).toBe(false)
    }
  })
})

describe('createModelsClient open', () => {
  // the server answers {url} only; name, unit and extension come from the list row
  const info = { url: 'https://cad-wind-tunnel-staging.s3.us-east-2.amazonaws.com/users/u/m1.stl?sig=abc' }
  const saved = { ...row, unit: 'cm', sizeBytes: 3 } as SavedModel

  it('gets the download link, fetches it without credentials and returns the blob with name, unit and extension', async () => {
    const { f, calls } = fakeFetch([json(info), new Response(new Uint8Array([1, 2, 3]), { status: 200 })])
    const r = await createModelsClient({ fetch: f }).open(saved)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.name).toBe('Wing')
    expect(r.unit).toBe('cm')
    expect(r.extension).toBe('.stl')
    expect(r.blob).toBeInstanceOf(Blob)
    expect(r.blob.size).toBe(3)
    expect(calls[0]!.url).toBe('/api/models/m1/file')
    expect(calls[0]!.init?.credentials).toBe('same-origin')
    expect(calls[1]!.url).toBe(info.url)
    expect(calls[1]!.init?.credentials).toBe('omit')
  })
  it('maps 404 on the link to not_found and makes no second request', async () => {
    const { f, calls } = fakeFetch([json({}, 404)])
    const r = await createModelsClient({ fetch: f }).open({ ...saved, id: 'nope' })
    expect(r).toMatchObject({ ok: false, reason: 'not_found' })
    expect(calls).toHaveLength(1)
  })
  it('fails when the S3 download is refused or throws', async () => {
    for (const second of [new Response('x', { status: 403 }), new Error('offline')]) {
      const { f } = fakeFetch([json(info), second])
      const r = await createModelsClient({ fetch: f }).open(saved)
      expect(r).toMatchObject({ ok: false, reason: 'failed' })
    }
  })
  it('refuses a download link that is not https on a bucket origin and never fetches it', async () => {
    const bad = [
      'http://cad-wind-tunnel-staging.s3.us-east-2.amazonaws.com/x',
      'https://evil.example.com/x',
      'https://cad-wind-tunnel-staging.s3.us-east-2.amazonaws.com.evil.com/x',
      'not a url',
    ]
    for (const url of bad) {
      const { f, calls } = fakeFetch([json({ url })])
      const r = await createModelsClient({ fetch: f }).open(saved)
      expect(r).toMatchObject({ ok: false, reason: 'failed' })
      expect(calls).toHaveLength(1)
    }
  })
  it('rejects a download over 50 MB by Content-Length, or whose size differs from the row', async () => {
    const big = new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-length': String(51 * 1024 * 1024) } })
    expect(await createModelsClient({ fetch: fakeFetch([json(info), big]).f }).open(saved)).toMatchObject({ ok: false, reason: 'failed' })
    const other = new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 })
    expect(await createModelsClient({ fetch: fakeFetch([json(info), other]).f }).open(saved)).toMatchObject({ ok: false, reason: 'failed' })
  })
  it('url-encodes the id so it cannot change the path', async () => {
    const { f, calls } = fakeFetch([json({}, 404)])
    await createModelsClient({ fetch: f }).open({ ...saved, id: 'a/../b?x=1' })
    expect(calls[0]!.url).toBe('/api/models/' + encodeURIComponent('a/../b?x=1') + '/file')
  })
})

describe('createModelsClient rename, setUnit, remove', () => {
  it('rename PATCHes only name as JSON', async () => {
    const { f, calls } = fakeFetch([json({ model: { ...row, name: 'New' } })])
    const r = await createModelsClient({ fetch: f }).rename('m1', 'New')
    expect(r).toEqual({ ok: true, model: { ...row, name: 'New' } })
    expect(calls[0]!.url).toBe('/api/models/m1')
    expect(calls[0]!.init?.method).toBe('PATCH')
    expect(calls[0]!.init?.credentials).toBe('same-origin')
    expect(new Headers(calls[0]!.init?.headers).get('content-type')).toBe('application/json')
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ name: 'New' })
  })
  it('setUnit PATCHes only unit as JSON', async () => {
    const { f, calls } = fakeFetch([json({ model: { ...row, unit: 'in' } })])
    const r = await createModelsClient({ fetch: f }).setUnit('m1', 'in')
    expect(r.ok).toBe(true)
    expect(calls[0]!.init?.method).toBe('PATCH')
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ unit: 'in' })
  })
  it('remove DELETEs and returns ok', async () => {
    const { f, calls } = fakeFetch([new Response(null, { status: 204 })])
    expect(await createModelsClient({ fetch: f }).remove('m1')).toEqual({ ok: true })
    expect(calls[0]!.url).toBe('/api/models/m1')
    expect(calls[0]!.init?.method).toBe('DELETE')
    expect(calls[0]!.init?.credentials).toBe('same-origin')
  })
  it.each([
    ['rename', (c: ReturnType<typeof createModelsClient>) => c.rename('m1', 'x')],
    ['setUnit', (c: ReturnType<typeof createModelsClient>) => c.setUnit('m1', 'mm')],
    ['remove', (c: ReturnType<typeof createModelsClient>) => c.remove('m1')],
  ])('%s maps 404, 429 and 401 and never echoes server text', async (_n, run) => {
    for (const [status, reason] of [[404, 'not_found'], [429, 'rate_limited'], [401, 'signed_out']] as const) {
      const { f } = fakeFetch([json({ error: SECRET }, status)])
      const r = await run(createModelsClient({ fetch: f }))
      expect(r).toMatchObject({ ok: false, reason })
      if (!r.ok) expect(r.message).not.toContain(SECRET)
    }
  })
})
