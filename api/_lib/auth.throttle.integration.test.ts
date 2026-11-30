import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAuth } from './auth'
import type { AuthConfig } from './authEnv'
import { DISABLED_AUTH_PATHS, REQUIRED_AUTH_PATHS } from './disabledPaths'
import { emailThrottleKey } from './emailKey'
import type { BuiltEmail } from './mailer'
import { cleanup, ensureSchema, ipMaker, post } from './testKit'
import { consume, peek } from './throttle'
import { throttleSecret } from './throttleSecret'

// Per-email limits, the daily mail cap, verified accounts, the endpoint list, secrets at rest and
// background mail, against a throwaway local Postgres only (AUTH_TEST_DATABASE_URL).
const url = process.env.AUTH_TEST_DATABASE_URL
const BASE = 'http://localhost:5173'
const RUN = Math.random().toString(36).slice(2, 10)
const SECRET = 'throttle-test-secret-' + RUN + '-'.padEnd(20, 'x')
const PASSWORD = 'correct horse battery'
const mail = (name: string) => `${name}-${RUN}@example.test`

describe.skipIf(!url)('throttling, verified accounts and storage', () => {
  const sent: { to: string; email: BuiltEmail }[] = []
  const ips = ipMaker()
  const emails: string[] = []
  let pool: Pool
  let auth: ReturnType<typeof createAuth>

  function config(extra: Partial<AuthConfig> = {}): AuthConfig {
    return {
      secret: SECRET,
      baseUrl: BASE,
      databaseUrl: url as string,
      captcha: { enabled: false, secretKey: null },
      google: { enabled: false, clientId: null, clientSecret: null },
      mail: { mode: 'console', user: null, password: null },
      // far above the real cap so repeated test runs on one day never trip it
      mailDailyCap: 100000,
      ...extra,
    }
  }
  const capture = async (to: string, email: BuiltEmail) => void sent.push({ to, email })
  const call = (a: typeof auth, path: string, body?: unknown, cookie?: string, ip?: string) => {
    const email = (body as { email?: unknown } | undefined)?.email
    if (typeof email === 'string') {
      emails.push(email)
    }
    return post((r) => a.handler(r), BASE, path, ip ?? ips.next(), body, cookie)
  }
  const codeFor = (email: string) => {
    const m = /\b(\d{6})\b/.exec(sent.filter((s) => s.to === email).at(-1)?.email.text ?? '')
    if (!m) {
      throw new Error('no code was sent')
    }
    return m[1]!
  }
  async function signUp(email: string, a = auth) {
    emails.push(email)
    return call(a, '/sign-up/email', { name: 'T', email, password: PASSWORD })
  }
  async function makeVerified(email: string) {
    expect((await signUp(email)).status).toBe(200)
    expect((await call(auth, '/email-otp/verify-email', { email, otp: codeFor(email) })).status).toBe(200)
  }
  async function rowCount(sql: string, args: unknown[]) {
    return Number((await pool.query(sql, args)).rows[0].n)
  }
  const sessions = (email: string) =>
    rowCount('select count(*) as n from "session" s join "user" u on u.id = s."userId" where u.email = $1', [email])

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 2 })
    await ensureSchema(pool)
    auth = createAuth(config(), { sendMail: capture })
  })

  afterAll(async () => {
    await cleanup(pool, auth, emails, SECRET, ips.used)
    await pool.query('delete from "authThrottle" where "key" like $1', ['mail:daily%:2000-01-01'])
    await pool.end()
  })

  describe('consume', () => {
    const key = 'test:consume:' + RUN

    it('lets exactly max of 30 concurrent calls through, then starts a new window after it expires', async () => {
      const results = await Promise.all(Array.from({ length: 30 }, () => consume(pool, key, 5, 1)))
      expect(results.filter(Boolean).length).toBe(5)
      expect(await peek(pool, key, 1)).toBe(30)
      await new Promise((resolve) => setTimeout(resolve, 1200))
      expect(await peek(pool, key, 1)).toBe(0)
      expect(await consume(pool, key, 5, 1)).toBe(true)
      expect(await peek(pool, key, 1)).toBe(1)
      await pool.query('delete from "authThrottle" where "key" = $1', [key])
    })
  })

  describe('verified accounts', () => {
    const email = mail('verified')
    const key = (a: string) => emailThrottleKey(email, a, throttleSecret(SECRET))!

    it('send-verification-otp sends nothing and stores nothing, and answers like any other email', async () => {
      await makeVerified(email)
      const mails = sent.filter((s) => s.to === email).length
      const ctx = await auth.$context
      const known = await call(auth, '/email-otp/send-verification-otp', { email, type: 'email-verification' })
      const unknown = await call(auth, '/email-otp/send-verification-otp', { email: mail('nobody'), type: 'email-verification' })
      expect(known.status).toBe(200)
      expect(known.json).toEqual({ success: true })
      expect({ status: unknown.status, json: unknown.json }).toEqual({ status: known.status, json: known.json })
      expect(sent.filter((s) => s.to === email).length).toBe(mails)
      expect(await ctx.internalAdapter.findVerificationValue('email-verification-otp-' + email)).toBeNull()
    })

    it('a valid code for a verified account creates no session', async () => {
      const ctx = await auth.$context
      const before = await sessions(email)
      // a real, stored code, as if one had been issued before the account was verified
      const otp = (await auth.api.createVerificationOTP({ body: { email, type: 'email-verification' } })) as string
      expect(await ctx.internalAdapter.findVerificationValue('email-verification-otp-' + email)).not.toBeNull()
      const r = await call(auth, '/email-otp/verify-email', { email, otp })
      expect(r.status).toBe(400)
      expect(r.json?.code).toBe('INVALID_OTP')
      expect(r.cookie).toBe('')
      expect(await sessions(email)).toBe(before)
    })

    it('a wrong code gives the same answer for verified, unverified and unknown emails', async () => {
      const unverified = mail('unverified')
      expect((await signUp(unverified)).status).toBe(200)
      const answers = []
      for (const e of [email, unverified, mail('nobody2')]) {
        const r = await call(auth, '/email-otp/verify-email', { email: e, otp: '000000' })
        answers.push({ status: r.status, json: r.json })
      }
      expect(answers[0]!.status).toBe(400)
      expect(answers[1]).toEqual(answers[0])
      expect(answers[2]).toEqual(answers[0])
    })

    it('has its throttle keys hashed, never the address', async () => {
      const rows = await pool.query('select "key" from "authThrottle" where "key" like $1', ['%' + key('otp-verify-hour').split(':')[1]])
      expect(rows.rows.length).toBeGreaterThan(0)
      for (const row of rows.rows) {
        expect(row.key).not.toContain('example')
      }
    })
  })

  describe('per-email limits across different addresses', () => {
    it('a second sign-up for one email within a minute is a 429, from another IP too', async () => {
      const email = mail('twice')
      expect((await signUp(email)).status).toBe(200)
      const again = await signUp(email)
      expect(again.status).toBe(429)
      expect(again.json?.message).toBe('Too many requests. Please try again later.')
    })

    it('the 21st sign-in in an hour for one email is a 429, identical for a known and an unknown email', async () => {
      const known = mail('limit-known')
      await makeVerified(known)
      const unknown = mail('limit-unknown')
      const last: Record<string, { status: number; json: unknown }> = {}
      for (const e of [known, unknown]) {
        let r = await call(auth, '/sign-in/email', { email: e, password: 'not the password' })
        for (let i = 1; i < 21; i += 1) {
          expect(r.status).toBe(401)
          r = await call(auth, '/sign-in/email', { email: e, password: 'not the password' })
        }
        last[e] = { status: r.status, json: r.json }
      }
      expect(last[known]!.status).toBe(429)
      expect(last[unknown]).toEqual(last[known])
    })

    it('10 failed code checks lock the email for the hour, whatever the IP', async () => {
      const email = mail('lockout')
      expect((await signUp(email)).status).toBe(200)
      for (let i = 0; i < 10; i += 1) {
        const r = await call(auth, '/email-otp/verify-email', { email, otp: '000000' })
        expect(r.status).not.toBe(429)
      }
      const locked = await call(auth, '/email-otp/verify-email', { email, otp: codeFor(email) })
      expect(locked.status).toBe(429)
      const failed = await rowCount('select "count" as n from "authThrottle" where "key" = $1', [
        emailThrottleKey(email, 'otp-verify-fail', throttleSecret(SECRET)),
      ])
      expect(failed).toBe(10)
    })
  })

  describe('daily mail cap', () => {
    it('refuses with 503 once the cap is used, and sends no more', async () => {
      const capped = createAuth(config({ mailDailyCap: 2 }), { sendMail: capture, now: () => new Date('2000-01-01T12:00:00Z') })
      await pool.query(`delete from "authThrottle" where "key" like 'mail:daily%:2000-01-01'`)
      const a = mail('cap-a')
      const b = mail('cap-b')
      const c = mail('cap-c')
      expect((await signUp(a, capped)).status).toBe(200)
      expect((await signUp(b, capped)).status).toBe(200)
      const third = await signUp(c, capped)
      expect(third.status).toBe(503)
      expect(sent.filter((s) => [a, b, c].includes(s.to)).length).toBe(2)
      expect(await rowCount(`select count(*) as n from "user" where email = $1`, [c])).toBe(0)
      expect(await rowCount(`select "count" as n from "authThrottle" where "key" = 'mail:daily:2000-01-01'`, [])).toBe(2)
    })
  })

  describe('endpoint surface', () => {
    it('required endpoints are reachable and disabled ones are 404', async () => {
      const surface = createAuth(
        config({ google: { enabled: true, clientId: 'fake-id', clientSecret: 'fake-secret' } }),
        { sendMail: capture },
      )
      const fill = (p: string) => p.replace(':id', 'google').replace(':token', 'abc123')
      const statuses = async (p: string) => {
        const g = await call(surface, fill(p), undefined)
        const o = await call(surface, fill(p), {})
        return [g.status, o.status]
      }
      expect(await statuses('/definitely-not-a-route')).toEqual([404, 404])
      for (const p of REQUIRED_AUTH_PATHS) {
        expect(await statuses(p), p).not.toEqual([404, 404])
      }
      for (const p of DISABLED_AUTH_PATHS) {
        expect(await statuses(p), p).toEqual([404, 404])
      }
    })
  })

  describe('secrets at rest', () => {
    it('stores the code identifier and the code unreadable, and keeps no OAuth tokens', async () => {
      const email = mail('atrest')
      expect((await signUp(email)).status).toBe(200)
      const code = codeFor(email)
      const rows = await pool.query('select "identifier", "value" from "verification" where "identifier" like $1 or "value" like $2', [
        '%' + email + '%',
        '%' + code + '%',
      ])
      expect(rows.rows).toEqual([])
      const ctx = await auth.$context
      expect(await ctx.internalAdapter.findVerificationValue('email-verification-otp-' + email)).not.toBeNull()

      const user = (await ctx.internalAdapter.findUserByEmail(email))!.user
      await ctx.internalAdapter.linkAccount({
        userId: user.id,
        providerId: 'google',
        accountId: 'g-' + RUN,
        accessToken: 'access-token-value',
        refreshToken: 'refresh-token-value',
        idToken: 'id-token-value',
        accessTokenExpiresAt: new Date(Date.now() + 3600_000),
        refreshTokenExpiresAt: new Date(Date.now() + 3600_000),
        scope: 'email',
      })
      const account = (await pool.query('select * from "account" where "accountId" = $1', ['g-' + RUN])).rows[0]
      expect(account.providerId).toBe('google')
      for (const column of ['accessToken', 'refreshToken', 'idToken', 'accessTokenExpiresAt', 'refreshTokenExpiresAt']) {
        expect(account[column], column).toBeNull()
      }
    })
  })

  describe('mail after the response', () => {
    it('hands the send to the background handler (waitUntil)', async () => {
      const background: Promise<unknown>[] = []
      const email = mail('background')
      const bg = createAuth(config(), { sendMail: capture, waitUntil: (p) => void background.push(p) })
      const before = sent.length
      expect((await signUp(email, bg)).status).toBe(200)
      expect(background.length).toBeGreaterThan(0)
      // the send is handed over after the response, so wait for it the way the platform would
      for (let i = 0; i < 40 && !sent.some((s) => s.to === email); i += 1) {
        await Promise.all(background)
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      expect(sent.length).toBeGreaterThan(before)
      expect(sent.some((s) => s.to === email)).toBe(true)
    })
  })
})
