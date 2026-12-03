import { describe, expect, it } from 'vitest'
import { guardRequest } from './authRequest'

// Better Auth only skips body parsing when the body is null, so an empty body must stay empty.
describe('guardRequest with an empty body', () => {
  it.each(['/api/auth/sign-out', '/api/auth?__p=sign-out'])('passes a bodyless POST through with a null body (%s)', async (p) => {
    const req = new Request('https://x.test' + p, { method: 'POST', headers: { 'content-type': 'application/json' } })
    const out = (await guardRequest(req)) as Request
    expect(out).toBeInstanceOf(Request)
    expect(out.body).toBeNull()
    expect(out.method).toBe('POST')
  })
  it('also for an empty string body', async () => {
    const req = new Request('https://x.test/api/auth/sign-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '' })
    const out = (await guardRequest(req)) as Request
    expect(out.body).toBeNull()
  })
  it('keeps a real body', async () => {
    const req = new Request('https://x.test/api/auth/sign-out', { method: 'POST', body: '{}' })
    const out = (await guardRequest(req)) as Request
    expect(await out.text()).toBe('{}')
  })
})
