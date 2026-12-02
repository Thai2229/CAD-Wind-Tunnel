import { describe, expect, it } from 'vitest'
import { guardRequest, MAX_BODY_BYTES } from './authRequest'

const post = (url: string, body: string, headers: Record<string, string> = {}) =>
  new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body })

async function ok(r: Request | Response) {
  expect(r).toBeInstanceOf(Request)
  return r as Request
}
async function refused(r: Request | Response) {
  expect(r).toBeInstanceOf(Response)
  expect((r as Response).status).toBe(400)
  expect(await (r as Response).json()).toEqual({ error: 'Bad request' })
}

describe('guardRequest', () => {
  it('rebuilds the URL and keeps method, headers and the POST body', async () => {
    const out = await ok(
      await guardRequest(post('https://x.test/api/auth?__p=sign-in%2Femail&a=1', JSON.stringify({ email: 'a@b.test' }), { cookie: 'k=v' })),
    )
    expect(out.url).toBe('https://x.test/api/auth/sign-in/email?a=1')
    expect(out.method).toBe('POST')
    expect(out.headers.get('cookie')).toBe('k=v')
    expect(await out.json()).toEqual({ email: 'a@b.test' })
  })
  it('passes an original GET through untouched', async () => {
    const req = new Request('https://x.test/api/auth/get-session')
    expect(await guardRequest(req)).toBe(req)
  })
  it.each(['/api/auth?__p=..', '/api/auth?__p=a.b', '/api/auth/a.b', '/api/auth', '/api/auth?__p=a%2Fb%2F'])('refuses the path %s', async (p) => {
    await refused(await guardRequest(post('https://x.test' + p, '{}')))
  })
  it('refuses a declared body over 10 KB and a streamed one without content-length', async () => {
    await refused(await guardRequest(post('https://x.test/api/auth/sign-up/email', '{}', { 'content-length': String(MAX_BODY_BYTES + 1) })))
    const big = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(MAX_BODY_BYTES))
        c.enqueue(new Uint8Array(1))
        c.close()
      },
    })
    const req = new Request('https://x.test/api/auth/sign-up/email', { method: 'POST', body: big, duplex: 'half' } as RequestInit)
    await refused(await guardRequest(req))
  })
  it('accepts a body of exactly 10 KB', async () => {
    const out = await ok(await guardRequest(post('https://x.test/api/auth/sign-up/email', 'x'.repeat(MAX_BODY_BYTES))))
    expect((await out.text()).length).toBe(MAX_BODY_BYTES)
  })
  it('refuses an email field over 254 characters and accepts 254', async () => {
    await refused(await guardRequest(post('https://x.test/api/auth/sign-in/email', JSON.stringify({ email: 'a'.repeat(255) }))))
    await ok(await guardRequest(post('https://x.test/api/auth/sign-in/email', JSON.stringify({ email: 'a'.repeat(254) }))))
  })
  it('lets a non-JSON body through for Better Auth to judge', async () => {
    await ok(await guardRequest(post('https://x.test/api/auth/sign-in/email', 'not json')))
  })
})
