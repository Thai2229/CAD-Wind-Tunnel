import { readFileSync } from 'node:fs'
import type { Pool } from 'pg'
import { emailThrottleKey } from './emailKey.js'
import { THROTTLED_PATHS, throttleRulesFor } from './throttlePolicy.js'
import { throttleSecret } from './throttleSecret.js'

// Shared by the database integration tests (never imported by app code).

// Applies 0002_auth.sql unless the tables are already there, so the suite also runs as a limited
// role that cannot create tables (see "Optional: a limited database role" in docs/ACCOUNTS.md).
export async function ensureSchema(pool: Pool) {
  const have = await pool.query(`select to_regclass('"authThrottle"') as t`)
  if (have.rows[0].t === null) {
    await pool.query(readFileSync(new URL('../../db/migrations/0002_auth.sql', import.meta.url), 'utf8'))
  }
}

// A fresh client address per call keeps Better Auth's per-IP limits out of the way.
export function ipMaker() {
  const used: string[] = []
  let n = 0
  return {
    used,
    next() {
      n += 1
      const ip = `10.${Math.floor(Math.random() * 200)}.${Math.floor(n / 250)}.${(n % 250) + 1}`
      used.push(ip)
      return ip
    },
  }
}

export function cookieOf(res: Response) {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter((c) => c !== undefined && !c.endsWith('='))
    .join('; ')
}

export async function post(
  handler: (request: Request) => Promise<Response>,
  base: string,
  path: string,
  ip: string,
  body?: unknown,
  cookie?: string,
) {
  const headers = new Headers({ 'x-real-ip': ip, origin: base })
  let method = 'GET'
  let payload: string | undefined
  if (body !== undefined) {
    method = 'POST'
    payload = JSON.stringify(body)
    headers.set('content-type', 'application/json')
  }
  if (cookie) {
    headers.set('cookie', cookie)
  }
  const res = await handler(new Request(base + '/api/auth' + path, { method, headers, body: payload }))
  const text = await res.text()
  let json: Record<string, unknown> | null = null
  try {
    json = JSON.parse(text)
  } catch {
    // an HTML 404 page, for example
  }
  return { status: res.status, json, cookie: cookieOf(res), text }
}

export async function cleanup(
  pool: Pool,
  auth: { $context: Promise<{ internalAdapter: { deleteVerificationByIdentifier(identifier: string): Promise<void> } }> },
  emails: string[],
  secret: string,
  ips: string[],
) {
  // reset-link rows hold the user id as their value, and their identifier is hashed
  await pool.query('delete from "verification" where "value" in (select "id" from "user" where email = any($1))', [emails])
  await pool.query('delete from "user" where email = any($1)', [emails])
  // identifiers are stored hashed, so they are deleted through Better Auth, which hashes them the same way
  const { internalAdapter } = await auth.$context
  for (const email of emails) {
    await internalAdapter.deleteVerificationByIdentifier('email-verification-otp-' + email)
  }
  await pool.query('delete from "rateLimit" where "key" like any($1)', [ips.map((ip) => `${ip}|%`)])
  const keys: string[] = []
  const derived = throttleSecret(secret)
  for (const email of emails) {
    for (const path of THROTTLED_PATHS) {
      const policy = throttleRulesFor(path)!
      for (const rule of policy.rules) {
        keys.push(emailThrottleKey(email, policy.action + '-' + rule.name, derived)!)
      }
    }
    keys.push(emailThrottleKey(email, 'otp-verify-fail', derived)!)
  }
  const today = new Date().toISOString().slice(0, 10)
  keys.push('mail:daily:' + today, 'mail:daily-code:' + today)
  await pool.query('delete from "authThrottle" where "key" = any($1)', [keys])
}

export async function resetThrottle(pool: Pool, email: string, secret: string) {
  const keys: string[] = []
  const derived = throttleSecret(secret)
  for (const path of THROTTLED_PATHS) {
    const policy = throttleRulesFor(path)!
    for (const rule of policy.rules) {
      keys.push(emailThrottleKey(email, policy.action + '-' + rule.name, derived)!)
    }
  }
  await pool.query('delete from "authThrottle" where "key" = any($1)', [keys])
}
