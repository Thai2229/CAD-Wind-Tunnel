import { describe, expect, it } from 'vitest'
import { withRestoredUrl } from './authRequest'

describe('withRestoredUrl', () => {
  it('rebuilds the URL and keeps method, headers and a streamed POST body', async () => {
    const req = new Request('https://x.test/api/auth?__p=sign-in%2Femail&a=1', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'k=v' },
      body: JSON.stringify({ email: 'a@b.test' }),
    })
    const out = withRestoredUrl(req)!
    expect(out.url).toBe('https://x.test/api/auth/sign-in/email?a=1')
    expect(out.method).toBe('POST')
    expect(out.headers.get('cookie')).toBe('k=v')
    expect(out.headers.get('content-type')).toBe('application/json')
    expect(await out.json()).toEqual({ email: 'a@b.test' })
  })
  it('returns the same request for an original URL and null for a bad one', () => {
    const ok = new Request('https://x.test/api/auth/get-session')
    expect(withRestoredUrl(ok)).toBe(ok)
    expect(withRestoredUrl(new Request('https://x.test/api/auth?__p=..'))).toBeNull()
  })
})
