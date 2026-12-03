import { Pool } from 'pg'
import { describe, expect, it, vi } from 'vitest'
import { createAuth } from './auth'
import type { AuthConfig } from './authEnv'
import { DISABLED_AUTH_PATHS, REQUIRED_AUTH_PATHS } from './disabledPaths'

// No database is contacted: Better Auth connects lazily, on the first query.
const config: AuthConfig = {
  secret: 'surface-test-secret-' + 'x'.repeat(30),
  baseUrl: 'http://localhost:5173',
  databaseUrl: 'postgres://nobody@127.0.0.1:1/none',
  captcha: { enabled: true, secretKey: 'test-key' },
  google: { enabled: true, clientId: 'fake-id', clientSecret: 'fake-secret' },
  mail: { mode: 'console', user: null, password: null },
}

function matchesTemplate(template: string, path: string) {
  const re = new RegExp('^' + template.replace(/:[A-Za-z]+/g, '[^/]+') + '$')
  return re.test(path)
}

describe('endpoint surface of the built auth object', () => {
  const auth = createAuth(config, { sendMail: async () => {} })

  it('every real endpoint with a path is either required or disabled', () => {
    const api = auth.api as unknown as Record<string, { path?: unknown }>
    const entries = Object.entries(api)
    expect(entries.length).toBeGreaterThan(20)
    const unknown: string[] = []
    let withPath = 0
    for (const [name, endpoint] of entries) {
      // endpoints without a path are server-only calls (auth.api.*), not reachable over HTTP
      if (typeof endpoint.path !== 'string') {
        continue
      }
      withPath += 1
      const known =
        REQUIRED_AUTH_PATHS.some((t) => matchesTemplate(t, endpoint.path as string)) || DISABLED_AUTH_PATHS.includes(endpoint.path as string)
      if (!known) {
        unknown.push(`${name}: ${endpoint.path as string}`)
      }
    }
    expect(withPath).toBeGreaterThan(20)
    expect(unknown).toEqual([])
  })

  it('every path in the two lists belongs to a real endpoint or to the built-in /ok and /error', () => {
    const api = auth.api as unknown as Record<string, { path?: unknown }>
    const real = Object.values(api).flatMap((e) => (typeof e.path === 'string' ? [e.path] : []))
    for (const p of [...REQUIRED_AUTH_PATHS, ...DISABLED_AUTH_PATHS]) {
      if (p === '/ok' || p === '/error') {
        continue
      }
      const found = real.some((r) => r === p || matchesTemplate(p, r) || matchesTemplate(r, p))
      expect(found, p).toBe(true)
    }
  })

  it('links accounts only when the local email is verified, set explicitly', () => {
    expect(auth.options.account?.accountLinking?.requireLocalEmailVerified).toBe(true)
    expect(auth.options.account?.accountLinking?.trustedProviders).toEqual(['google'])
  })

  it('ends the database pool when building Better Auth throws', () => {
    const end = vi.spyOn(Pool.prototype, 'end')
    expect(() => createAuth({ ...config, baseUrl: 'not a url' })).toThrow()
    expect(end).toHaveBeenCalledTimes(1)
    end.mockRestore()
  })
})
