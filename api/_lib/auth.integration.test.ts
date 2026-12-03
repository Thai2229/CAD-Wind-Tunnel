import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAuth } from './auth'
import type { BuiltEmail } from './mailer'
import { cleanup, ensureSchema, resetThrottle } from './testKit'

// Better Auth turns its Origin check off under vitest, so that check is proved against the dev server instead.
// Runs against a throwaway local Postgres only:
//   AUTH_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5499/authtest npm test
const url = process.env.AUTH_TEST_DATABASE_URL
const BASE = 'http://localhost:5173'
const PASSWORD = 'correct horse battery'
const RUN = Math.random().toString(36).slice(2, 10)
const EMAIL = `it-${RUN}@example.test`
const NAME = 'Integration Test'
const SECRET = 'integration-test-secret-' + RUN + '-'.padEnd(20, 'x')

describe.skipIf(!url)('Better Auth against a real database', () => {
  const sent: { to: string; email: BuiltEmail }[] = []
  let pool: Pool
  let auth: ReturnType<typeof createAuth>
  let ipCounter = 0
  const ips: string[] = []

  // A fresh client IP per call keeps the 3 per 10 seconds sign-in limit out of the way, except where it is tested.
  function freshIp() {
    ipCounter += 1
    const ip = `10.${Math.floor(Math.random() * 200)}.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`
    ips.push(ip)
    return ip
  }

  async function call(path: string, body?: unknown, extra: { cookie?: string; ip?: string } = {}) {
    const headers = new Headers({ 'x-real-ip': extra.ip ?? freshIp(), origin: BASE })
    if (extra.cookie) {
      headers.set('cookie', extra.cookie)
    }
    let method = 'GET'
    let payload: string | undefined
    if (body !== undefined) {
      method = 'POST'
      payload = JSON.stringify(body)
      headers.set('content-type', 'application/json')
    }
    const res = await auth.handler(new Request(BASE + '/api/auth' + path, { method, headers, body: payload }))
    const text = await res.text()
    let json: Record<string, unknown> = {}
    if (text !== '') {
      json = JSON.parse(text)
    }
    return { status: res.status, json, cookie: cookieOf(res) }
  }

  function cookieOf(res: Response) {
    return res.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .filter((c) => c !== undefined && !c.endsWith('='))
      .join('; ')
  }

  function lastCode() {
    const mail = sent.filter((s) => s.to === EMAIL).at(-1)
    const match = /\b(\d{6})\b/.exec(mail?.email.text ?? '')
    if (!match) {
      throw new Error('no code was sent')
    }
    return match[1]!
  }

  async function signIn(password: string, ip?: string) {
    return call('/sign-in/email', { email: EMAIL, password }, { ip })
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 2 })
    await ensureSchema(pool)
    auth = createAuth(
      {
        secret: SECRET,
        baseUrl: BASE,
        databaseUrl: url as string,
        captcha: { enabled: false, secretKey: null },
        google: { enabled: false, clientId: null, clientSecret: null },
        mail: { mode: 'console', user: null, password: null },
        mailDailyCap: 100000,
      },
      { sendMail: async (to, email) => void sent.push({ to, email }) },
    )
  })

  afterAll(async () => {
    await cleanup(pool, auth, [EMAIL, `long-${EMAIL}`, `rate-${RUN}@example.test`], SECRET, ips)
    await pool.end()
  })

  it('sign-up gives no session and sign-in is refused until the email is verified', async () => {
    const up = await call('/sign-up/email', { name: NAME, email: EMAIL, password: PASSWORD })
    expect(up.status).toBe(200)
    expect(up.cookie).toBe('')
    expect(sent.some((s) => s.to === EMAIL)).toBe(true)
    const refused = await signIn(PASSWORD)
    expect(refused.status).toBe(403)
    expect(refused.json.code).toBe('EMAIL_NOT_VERIFIED')
    expect(refused.cookie).toBe('')
  })

  it('a duplicate sign-up gets the plain message', async () => {
    // the per-email sign-up limit (1 a minute) would answer 429 first, so start its window over
    await resetThrottle(pool, EMAIL, SECRET)
    const dup = await call('/sign-up/email', { name: NAME, email: EMAIL.toUpperCase(), password: PASSWORD })
    expect(dup.status).toBe(422)
    expect(dup.json.code).toBe('USER_ALREADY_EXISTS')
    expect(dup.json.message).toBe('An account with this email already exists.')
  })

  it('a wrong code 5 times locks the code, even the right one then', async () => {
    const good = lastCode()
    const wrong = good === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i += 1) {
      const r = await call('/email-otp/verify-email', { email: EMAIL, otp: wrong })
      expect(r.status).toBe(400)
      expect(r.json.code).toBe('INVALID_OTP')
    }
    const locked = await call('/email-otp/verify-email', { email: EMAIL, otp: good })
    expect(locked.status).toBe(403)
    expect(locked.json.code).toBe('TOO_MANY_ATTEMPTS')
  })

  it('the correct code of a new email verifies and signs in', async () => {
    const before = sent.length
    const again = await call('/email-otp/send-verification-otp', { email: EMAIL, type: 'email-verification' })
    expect(again.status).toBe(200)
    expect(sent.length).toBe(before + 1)
    const ok = await call('/email-otp/verify-email', { email: EMAIL, otp: lastCode() })
    expect(ok.status).toBe(200)
    expect(ok.cookie).not.toBe('')
  })

  it('sign-in works, get-session returns the user, sign-out ends it', async () => {
    const inn = await signIn(PASSWORD)
    expect(inn.status).toBe(200)
    expect(inn.cookie).not.toBe('')
    const session = await call('/get-session', undefined, { cookie: inn.cookie })
    expect(session.status).toBe(200)
    const user = session.json.user as { email: string; name: string; image: unknown; emailVerified: boolean }
    expect(user.email).toBe(EMAIL)
    expect(user.name).toBe(NAME)
    expect(user.image).toBeNull()
    expect(user.emailVerified).toBe(true)
    const out = await call('/sign-out', {}, { cookie: inn.cookie })
    expect(out.status).toBe(200)
    const after = await call('/get-session', undefined, { cookie: inn.cookie })
    expect(after.json).toBeNull()
  })

  it('a wrong password gives the invalid credentials error', async () => {
    const r = await signIn('not the password')
    expect(r.status).toBe(401)
    expect(r.json.code).toBe('INVALID_EMAIL_OR_PASSWORD')
  })

  it('a name over 100 characters is refused', async () => {
    const r = await call('/sign-up/email', { name: 'x'.repeat(101), email: `long-${EMAIL}`, password: PASSWORD })
    expect(r.status).toBe(400)
  })

  it('rapid sign-ins from one client are rate limited with a 429', async () => {
    // Better Auth allows 3 per 10 seconds. The counter is read and written without a lock, and a slow
    // database can let the window expire mid-burst, so ask for "a 429 within 8 tries", not exactly the 4th.
    // An unknown email keeps the per-email limit (20 an hour) out of this.
    const ip = freshIp()
    const statuses: number[] = []
    for (let i = 0; i < 8; i += 1) {
      const r = await call('/sign-in/email', { email: `rate-${RUN}@example.test`, password: 'not the password' }, { ip })
      statuses.push(r.status)
      if (r.status === 429) {
        break
      }
    }
    expect(statuses).toContain(429)
    expect(statuses.slice(0, 3)).not.toContain(429)
  })
})
