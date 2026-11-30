import { Pool } from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createAuth } from './auth'
import type { AuthConfig } from './authEnv'
import { cleanup, ensureSchema, resetThrottle } from './testKit'

// Proves the order of the sign-up checks with the real captcha plugin: the captcha first, then
// "mail configured", then "email already exists". Cloudflare's siteverify call is stubbed.
// Runs against a throwaway local Postgres only (AUTH_TEST_DATABASE_URL).
const url = process.env.AUTH_TEST_DATABASE_URL
const BASE = 'http://localhost:5173'
const RUN = Math.random().toString(36).slice(2, 10)
const EXISTING = `cap-existing-${RUN}@example.test`
const NEW = `cap-new-${RUN}@example.test`
const NONE = `cap-none-${RUN}@example.test`
const PASSWORD = 'correct horse battery'
const SECRET = 'captcha-test-secret-' + RUN + '-'.padEnd(20, 'x')

describe.skipIf(!url)('sign-up check order with captcha', () => {
  let pool: Pool
  let auth: ReturnType<typeof createAuth>
  let authNoMail: ReturnType<typeof createAuth>
  let verdict: Record<string, unknown> = { success: true, hostname: 'localhost' }
  let siteverifyCalls = 0
  let n = 0
  const ips: string[] = []
  const realFetch = globalThis.fetch

  function config(mode: AuthConfig['mail']['mode']): AuthConfig {
    return {
      secret: SECRET,
      baseUrl: BASE,
      databaseUrl: url as string,
      captcha: { enabled: true, secretKey: 'test-turnstile-secret' },
      google: { enabled: false, clientId: null, clientSecret: null },
      mail: { mode, user: null, password: null },
      mailDailyCap: 100000,
    }
  }

  async function signUp(handler: typeof auth, email: string, withCaptcha: boolean) {
    n += 1
    const ip = `10.${200 + Math.floor(Math.random() * 50)}.${n}.${Math.floor(Math.random() * 250) + 1}`
    ips.push(ip)
    const headers = new Headers({ 'content-type': 'application/json', 'x-real-ip': ip, origin: BASE })
    if (withCaptcha) {
      headers.set('x-captcha-response', 'token')
    }
    const res = await handler.handler(
      new Request(BASE + '/api/auth/sign-up/email', {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'Cap', email, password: PASSWORD }),
      }),
    )
    return { status: res.status, json: (await res.json()) as Record<string, unknown> }
  }

  async function userCount(email: string) {
    const r = await pool.query('select count(*)::int as n from "user" where email = $1', [email])
    return r.rows[0].n as number
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 2 })
    await ensureSchema(pool)
    auth = createAuth(config('console'), { sendMail: async () => {} })
    authNoMail = createAuth(config('none'))
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      if (String(input instanceof Request ? input.url : input).includes('challenges.cloudflare.com')) {
        siteverifyCalls += 1
        return Response.json(verdict)
      }
      return realFetch(input, init)
    }) as typeof fetch
    // an existing account, made through the real flow with a valid captcha
    verdict = { success: true, hostname: 'localhost' }
    expect((await signUp(auth, EXISTING, true)).status).toBe(200)
  })

  afterEach(() => {
    verdict = { success: true, hostname: 'localhost' }
  })

  afterAll(async () => {
    globalThis.fetch = realFetch
    vi.restoreAllMocks()
    await cleanup(pool, auth, [EXISTING, NEW, NONE], SECRET, ips)
    await pool.end()
  })

  it('refuses a sign-up with no captcha header and creates no user', async () => {
    const calls = siteverifyCalls
    const r = await signUp(auth, NEW, false)
    expect(r.status).toBe(400)
    expect(r.json.code).toBe('MISSING_RESPONSE')
    expect(siteverifyCalls).toBe(calls)
    expect(await userCount(NEW)).toBe(0)
  })

  it('gives the captcha error, not USER_ALREADY_EXISTS, for an existing email without a valid captcha', async () => {
    await resetThrottle(pool, EXISTING, SECRET)
    const noHeader = await signUp(auth, EXISTING, false)
    expect(noHeader.json.code).toBe('MISSING_RESPONSE')
    verdict = { success: false }
    await resetThrottle(pool, EXISTING, SECRET)
    const failed = await signUp(auth, EXISTING, true)
    expect(failed.status).toBe(403)
    expect(failed.json.code).not.toBe('USER_ALREADY_EXISTS')
    expect(failed.json.code).toBe('VERIFICATION_FAILED')
  })

  it('with a valid captcha a duplicate says so and a new email proceeds', async () => {
    await resetThrottle(pool, EXISTING, SECRET)
    const dup = await signUp(auth, EXISTING, true)
    expect(dup.status).toBe(422)
    expect(dup.json.code).toBe('USER_ALREADY_EXISTS')
    const fresh = await signUp(auth, NEW, true)
    expect(fresh.status).toBe(200)
    expect(await userCount(NEW)).toBe(1)
  })

  it('refuses when siteverify says success:false, and creates no user', async () => {
    verdict = { success: false }
    const r = await signUp(auth, NONE, true)
    expect(r.status).toBe(403)
    expect(await userCount(NONE)).toBe(0)
  })

  it('refuses a token issued for another hostname', async () => {
    verdict = { success: true, hostname: 'evil.example' }
    const r = await signUp(auth, NONE, true)
    expect(r.status).toBe(403)
    expect(await userCount(NONE)).toBe(0)
  })

  describe('password reset needs the captcha too', () => {
    async function requestReset(email: string, withCaptcha: boolean) {
      n += 1
      const ip = `10.${150 + Math.floor(Math.random() * 40)}.${n}.${Math.floor(Math.random() * 250) + 1}`
      ips.push(ip)
      const headers = new Headers({ 'content-type': 'application/json', 'x-real-ip': ip, origin: BASE })
      if (withCaptcha) {
        headers.set('x-captcha-response', 'token')
      }
      const res = await auth.handler(
        new Request(BASE + '/api/auth/request-password-reset', {
          method: 'POST',
          headers,
          body: JSON.stringify({ email, redirectTo: BASE + '/reset' }),
        }),
      )
      return { status: res.status, json: (await res.json()) as Record<string, unknown> }
    }

    it('refuses a request with no captcha, for a known and an unknown email alike', async () => {
      const calls = siteverifyCalls
      const known = await requestReset(EXISTING, false)
      const unknown = await requestReset(`cap-nobody-${RUN}@example.test`, false)
      expect(known.status).toBe(400)
      expect(known.json.code).toBe('MISSING_RESPONSE')
      expect(unknown).toEqual(known)
      expect(siteverifyCalls).toBe(calls)
    })

    it('refuses a failed captcha and accepts a valid one', async () => {
      await resetThrottle(pool, EXISTING, SECRET)
      verdict = { success: false }
      expect((await requestReset(EXISTING, true)).status).toBe(403)
      verdict = { success: true, hostname: 'localhost' }
      expect((await requestReset(EXISTING, true)).status).toBe(200)
    })
  })

  it('mail mode none still returns 500 before creating the user', async () => {
    const r = await signUp(authNoMail, NONE, true)
    expect(r.status).toBe(500)
    expect(r.json.message).toBe('Email is not configured')
    expect(await userCount(NONE)).toBe(0)
  })
})
