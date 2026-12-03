import { emailOTPClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/client'
import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import handler from '../auth'
import { getAuth } from './auth'
import { cleanup, ensureSchema, ipMaker } from './testKit'

// The real Better Auth browser client talking to api/auth.ts (so through guardRequest), in the original
// URL shape and in the shape Vercel's rewrite produces (/api/auth?__p=...). Local Postgres only.
const url = process.env.AUTH_TEST_DATABASE_URL
const BASE = 'http://localhost:5173'
const RUN = Math.random().toString(36).slice(2, 10)
const SECRET = 'client-test-secret-' + RUN + '-'.padEnd(20, 'x')
const PASSWORD = 'correct horse battery'

describe.skipIf(!url)('real client through the function', () => {
  const ips = ipMaker()
  const emails: string[] = []
  const logged: string[] = []
  let pool: Pool

  beforeAll(async () => {
    process.env.BETTER_AUTH_SECRET = SECRET
    process.env.BETTER_AUTH_URL = BASE
    process.env.DATABASE_URL = url
    delete process.env.TURNSTILE_SECRET_KEY
    delete process.env.GMAIL_USER
    delete process.env.GMAIL_APP_PASSWORD
    ;(globalThis as { __cadAuth?: unknown }).__cadAuth = undefined
    pool = new Pool({ connectionString: url, max: 2 })
    await ensureSchema(pool)
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => void logged.push(args.join(' ')))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterAll(async () => {
    vi.restoreAllMocks()
    await cleanup(pool, getAuth(), emails, SECRET, ips.used)
    await pool.end()
  })

  function makeClient(shape: 'original' | 'rewritten') {
    let cookie = ''
    const seen: string[] = []
    const customFetchImpl = async (input: string | URL | Request, init?: RequestInit) => {
      const target = new URL(input instanceof Request ? input.url : String(input))
      let finalUrl = target.toString()
      if (shape === 'rewritten') {
        const rest = target.pathname.slice('/api/auth/'.length)
        let extra = ''
        if (target.search !== '') {
          extra = '&' + target.search.slice(1)
        }
        finalUrl = BASE + '/api/auth?__p=' + encodeURIComponent(rest) + extra
      }
      const headers = new Headers(init?.headers)
      headers.set('origin', BASE)
      headers.set('x-real-ip', ips.next())
      if (cookie !== '') {
        headers.set('cookie', cookie)
      }
      const res = await handler.fetch(new Request(finalUrl, { ...init, headers }))
      seen.push(`${init?.method ?? 'GET'} ${target.pathname} ${res.status}`)
      const jar = res.headers.getSetCookie()
      if (jar.length > 0) {
        cookie = jar
          .map((c) => c.split(';')[0])
          .filter((c) => c !== undefined && !c.endsWith('='))
          .join('; ')
      }
      return res
    }
    const client = createAuthClient({
      baseURL: BASE,
      basePath: '/api/auth',
      plugins: [emailOTPClient()],
      fetchOptions: { customFetchImpl },
    })
    return { client, seen, hasCookie: () => cookie !== '' }
  }

  const codeFor = (email: string) => {
    const line = logged.filter((l) => l.includes(email)).at(-1) ?? ''
    const at = logged.lastIndexOf(line)
    const m = /\b(\d{6})\b/.exec(logged.slice(at, at + 2).join('\n'))
    if (!m) {
      throw new Error('no code in the dev mail log')
    }
    return m[1]!
  }

  it.each(['original', 'rewritten'] as const)('sign-up, code, session, sign-out, sign-in, resend and reset all work (%s URL shape)', async (shape) => {
    const { client, seen, hasCookie } = makeClient(shape)
    const email = `client-${shape}-${RUN}@example.test`
    const other = `client2-${shape}-${RUN}@example.test`
    emails.push(email, other)

    const up = await client.signUp.email({ name: 'Client', email, password: PASSWORD })
    expect(up.error).toBeNull()
    expect(hasCookie()).toBe(false)

    const refused = await client.signIn.email({ email, password: PASSWORD })
    expect(refused.error?.status).toBe(403)

    const verified = await client.emailOtp.verifyEmail({ email, otp: codeFor(email) })
    expect(verified.error).toBeNull()
    expect(hasCookie()).toBe(true)

    const session = await client.getSession()
    expect(session.error).toBeNull()
    expect(session.data?.user.email).toBe(email)

    // the call a real page makes: a POST with a JSON content type and no useful body
    const out = await client.signOut()
    expect(out.error).toBeNull()
    expect((await client.getSession()).data).toBeNull()

    const inn = await client.signIn.email({ email, password: PASSWORD })
    expect(inn.error).toBeNull()
    expect((await client.getSession()).data?.user.email).toBe(email)

    // a second, unverified account: resend a code, and ask for a reset link
    expect((await client.signUp.email({ name: 'Other', email: other, password: PASSWORD })).error).toBeNull()
    const resend = await client.emailOtp.sendVerificationOtp({ email: other, type: 'email-verification' })
    expect(resend.error).toBeNull()
    const reset = await client.requestPasswordReset({ email, redirectTo: BASE + '/reset' })
    expect(reset.error).toBeNull()

    // a POST with a JSON content type and no body at all (not even "{}"), as a plain fetch can send
    const bare = await handler.fetch(
      new Request(BASE + (shape === 'original' ? '/api/auth/sign-out' : '/api/auth?__p=sign-out'), {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: BASE, 'x-real-ip': ips.next() },
      }),
    )
    expect(bare.status).toBe(200)

    expect(seen.some((s) => s.startsWith('POST /api/auth/sign-out 200'))).toBe(true)
    expect(seen.filter((s) => s.endsWith(' 400'))).toEqual([])
  })
})
