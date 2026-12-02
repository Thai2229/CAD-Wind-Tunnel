import { afterEach, describe, expect, it } from 'vitest'
import handler from './auth-config'

const KEYS = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'TURNSTILE_SECRET_KEY', 'TURNSTILE_SITE_KEY', 'DATABASE_URL']
const saved: Record<string, string | undefined> = {}
for (const k of KEYS) saved[k] = process.env[k]

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
})

describe('GET /api/auth-config', () => {
  it('answers 405 with Allow: GET and no-store for other methods', async () => {
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      const res = handler.fetch(new Request('http://localhost/api/auth-config', { method }))
      expect(res.status).toBe(405)
      expect(res.headers.get('allow')).toBe('GET')
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
  })

  it('returns the public settings as JSON with no-store and never a secret', async () => {
    process.env.GOOGLE_CLIENT_ID = 'gid-DISTINCT-123456'
    process.env.GOOGLE_CLIENT_SECRET = 'gsecret-DISTINCT-123456'
    process.env.TURNSTILE_SECRET_KEY = 'tsecret-DISTINCT-123456'
    process.env.TURNSTILE_SITE_KEY = '0x4AAAAAAAsitekey_public'
    process.env.DATABASE_URL = 'postgres://u:DBPASS-DISTINCT@h/db'
    const res = handler.fetch(new Request('http://localhost/api/auth-config'))
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('content-type')).toMatch(/application\/json/)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ google: true, captcha: { enabled: true, siteKey: '0x4AAAAAAAsitekey_public' } })
    for (const secret of ['gid-DISTINCT', 'gsecret-DISTINCT', 'tsecret-DISTINCT', 'DBPASS-DISTINCT']) {
      expect(text).not.toContain(secret)
    }
  })

  it('reports nothing enabled when nothing is set', async () => {
    for (const k of KEYS) delete process.env[k]
    const res = handler.fetch(new Request('http://localhost/api/auth-config'))
    expect(await res.json()).toEqual({ google: false, captcha: { enabled: false, siteKey: null } })
  })
})
