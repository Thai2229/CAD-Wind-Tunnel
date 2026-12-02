import { afterEach, describe, expect, it, vi } from 'vitest'
import handler from './auth-config'

const KEYS = [
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'TURNSTILE_SECRET_KEY',
  'TURNSTILE_SITE_KEY',
  'DATABASE_URL',
  'BETTER_AUTH_URL',
  'BETTER_AUTH_SECRET',
  'ALLOW_NO_CAPTCHA',
]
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
    process.env.BETTER_AUTH_URL = 'http://localhost:5173'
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

  it('reports nothing enabled when only the required settings are set', async () => {
    for (const k of KEYS) delete process.env[k]
    process.env.DATABASE_URL = 'postgres://postgres@127.0.0.1:5499/x'
    process.env.BETTER_AUTH_URL = 'http://localhost:5173'
    const res = handler.fetch(new Request('http://localhost/api/auth-config'))
    expect(await res.json()).toEqual({ google: false, captcha: { enabled: false, siteKey: null } })
  })

  describe('when the server settings are incomplete', () => {
    const setup = () => {
      for (const k of KEYS) delete process.env[k]
      process.env.GOOGLE_CLIENT_ID = 'gid-DISTINCT-123456' // half-configured: an error in readAuthEnv
      process.env.DATABASE_URL = 'postgres://u:DBPASS-DISTINCT@h/db'
    }

    it('answers 404 with the fixed body and no-store, and never names a variable or a secret', async () => {
      setup()
      const res = handler.fetch(new Request('http://localhost/api/auth-config'))
      expect(res.status).toBe(404)
      expect(res.headers.get('cache-control')).toBe('no-store')
      const text = await res.text()
      expect(JSON.parse(text)).toEqual({ error: 'Accounts are not set up' })
      expect(text).not.toMatch(/BETTER_AUTH|DATABASE_URL|GOOGLE|DISTINCT/)
    })

    it('warns with the variable names only, once per cold start', async () => {
      setup()
      vi.resetModules() // a fresh module is a fresh cold start
      const fresh = (await import('./auth-config')).default
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      fresh.fetch(new Request('http://localhost/api/auth-config'))
      fresh.fetch(new Request('http://localhost/api/auth-config'))
      const lines = warn.mock.calls.map((c) => c.join(' '))
      warn.mockRestore()
      expect(lines.length).toBe(1)
      expect(lines[0]).toContain('BETTER_AUTH_URL')
      expect(lines[0]).toContain('GOOGLE_CLIENT_SECRET')
      expect(lines[0]).not.toMatch(/DISTINCT|postgres:/)
    })

    it('keeps the 405 for other methods', () => {
      setup()
      const res = handler.fetch(new Request('http://localhost/api/auth-config', { method: 'POST' }))
      expect(res.status).toBe(405)
      expect(res.headers.get('cache-control')).toBe('no-store')
    })
  })
})
