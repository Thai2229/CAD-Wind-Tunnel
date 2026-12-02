import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createAuth } from './auth'
import type { AuthConfig } from './authEnv'
import { emailThrottleKey } from './emailKey'
import type { BuiltEmail } from './mailer'
import { cleanup, ensureSchema, ipMaker, post } from './testKit'
import { throttleSecret } from './throttleSecret'

// Lockout abuse, fail-closed throttling and the reserved part of the daily mail budget.
// Local throwaway Postgres only (AUTH_TEST_DATABASE_URL).
const url = process.env.AUTH_TEST_DATABASE_URL
const BASE = 'http://localhost:5173'
const RUN = Math.random().toString(36).slice(2, 10)
const SECRET = 'limits-test-secret-' + RUN + '-'.padEnd(20, 'x')
const PASSWORD = 'correct horse battery'
const mail = (name: string) => `${name}-${RUN}@example.test`

describe.skipIf(!url)('limits and the mail budget', () => {
  const sent: { to: string; email: BuiltEmail }[] = []
  const ips = ipMaker()
  const emails: string[] = []
  let pool: Pool

  function config(extra: Partial<AuthConfig> = {}): AuthConfig {
    return {
      secret: SECRET,
      baseUrl: BASE,
      databaseUrl: url as string,
      captcha: { enabled: false, secretKey: null },
      google: { enabled: false, clientId: null, clientSecret: null },
      mail: { mode: 'console', user: null, password: null },
      mailDailyCap: 100000,
      ...extra,
    }
  }
  const capture = async (to: string, email: BuiltEmail) => void sent.push({ to, email })
  const call = (a: ReturnType<typeof createAuth>, path: string, body?: unknown) => {
    const email = (body as { email?: unknown } | undefined)?.email
    if (typeof email === 'string') {
      emails.push(email.trim())
    }
    return post((r) => a.handler(r), BASE, path, ips.next(), body)
  }
  const signUp = (a: ReturnType<typeof createAuth>, email: string) => call(a, '/sign-up/email', { name: 'L', email, password: PASSWORD })
  const reset = (a: ReturnType<typeof createAuth>, email: string) =>
    call(a, '/request-password-reset', { email, redirectTo: BASE + '/reset' })
  const keyCount = async (email: string, action: string) =>
    Number((await pool.query('select count(*) as n from "authThrottle" where "key" = $1', [emailThrottleKey(email, action, throttleSecret(SECRET))])).rows[0].n)
  const days = ['2000-02-01', '2000-02-02', '2000-02-03'].map((d) => `mail:daily%:${d}`)

  let plain: ReturnType<typeof createAuth>
  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 2 })
    await ensureSchema(pool)
    // start from empty counters even if an earlier run was interrupted
    await pool.query('delete from "authThrottle" where "key" like any($1)', [days])
    plain = createAuth(config(), { sendMail: capture })
  })
  afterAll(async () => {
    await cleanup(pool, plain, emails, SECRET, ips.used)
    await pool.query('delete from "authThrottle" where "key" like any($1)', [days])
    await pool.end()
  })

  describe('requests Better Auth rejects anyway are not charged', () => {
    it('an email with surrounding spaces or no address shape does not use the real address bucket', async () => {
      const victim = mail('victim')
      for (let i = 0; i < 25; i += 1) {
        const r = await call(plain, '/sign-in/email', { email: ' ' + victim, password: 'x'.repeat(10) })
        expect(r.status).not.toBe(429)
      }
      for (let i = 0; i < 25; i += 1) {
        expect((await call(plain, '/sign-in/email', { email: 'not-an-email', password: 'x'.repeat(10) })).status).not.toBe(429)
      }
      expect(await keyCount(victim, 'signin-signin-hour')).toBe(0)
      // the real address still has its whole allowance
      const real = await call(plain, '/sign-in/email', { email: victim, password: 'x'.repeat(10) })
      expect(real.status).toBe(401)
      expect(await keyCount(victim, 'signin-signin-hour')).toBe(1)
    })
  })

  describe('fail closed', () => {
    it('a usable address with a throttle key that cannot be built is a 500, not a skipped limit', async () => {
      const broken = createAuth(config(), { sendMail: capture, throttleSecret: 'short' })
      const r = await call(broken, '/sign-in/email', { email: mail('closed'), password: 'x'.repeat(10) })
      expect(r.status).toBe(500)
      // an address that is not usable is still just Better Auth's own 400
      expect((await call(broken, '/sign-in/email', { email: 'nope', password: 'x'.repeat(10) })).status).toBe(400)
    })
  })

  describe('reserved budget', () => {
    it('sign-up and code mail stop at cap minus the reserve, and reset mail can use the rest', async () => {
      // cap 8: the reserve is a quarter of it (2), so 6 for sign-up and codes
      const a = createAuth(config({ mailDailyCap: 8 }), { sendMail: capture, now: () => new Date('2000-02-01T10:00:00Z') })
      const users = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map(mail)
      for (const u of users) {
        expect((await signUp(a, u)).status).toBe(200)
      }
      const before = sent.length
      expect((await signUp(a, mail('r7'))).status).toBe(503)
      expect(await pool.query('select 1 from "user" where email = $1', [mail('r7')]).then((r) => r.rowCount)).toBe(0)
      expect((await reset(a, users[0]!)).status).toBe(200)
      expect((await reset(a, users[1]!)).status).toBe(200)
      expect(sent.length).toBe(before + 2)
      const third = await reset(a, users[2]!)
      expect(third.status).toBe(503)
      expect(sent.length).toBe(before + 2)
    })

    it('logs one line without addresses when 80 percent of the day is used', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const a = createAuth(config({ mailDailyCap: 10 }), { sendMail: capture, now: () => new Date('2000-02-02T10:00:00Z') })
      const users = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8'].map(mail)
      for (const u of users.slice(0, 7)) {
        await signUp(a, u)
      }
      const lines = () => warn.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('80 percent'))
      expect(lines()).toEqual([])
      await signUp(a, users[7]!)
      expect(lines().length).toBe(1)
      expect(lines()[0]).not.toContain('example.test')
      await reset(a, users[0]!)
      expect(lines().length).toBe(1)
      warn.mockRestore()
    })
  })
})
