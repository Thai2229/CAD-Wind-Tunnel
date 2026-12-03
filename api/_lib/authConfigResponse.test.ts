import { describe, expect, it } from 'vitest'
import { authConfigResponse, authConfigVariableNames } from './publicConfig'

const SECRET = 'S3CRET-' + 'x'.repeat(40) + '-DISTINCT'
const DB = 'postgres://dbuser:DBPASS-9f8e7d@db.example.test/neondb?sslmode=require'
const TURN = 'turnstile-secret-QRS456'
const GSECRET = 'google-client-secret-XYZ789'
const GMAIL_PASS = 'abcdEFGHijklMNOP'
const SITE = '0x4AAAAAAAsitekey_public'
const VALUES = [SECRET, 'DBPASS-9f8e7d', TURN, GSECRET, GMAIL_PASS]

const prod = {
  BETTER_AUTH_SECRET: SECRET,
  BETTER_AUTH_URL: 'https://cad-wind-tunnel.vercel.app',
  DATABASE_URL: DB,
  TURNSTILE_SECRET_KEY: TURN,
  TURNSTILE_SITE_KEY: SITE,
  GMAIL_USER: 'sender@gmail.example',
  GMAIL_APP_PASSWORD: GMAIL_PASS,
  NODE_ENV: 'production',
}
const NOT_SET_UP = { status: 404, body: { error: 'Accounts are not set up' } }

describe('authConfigResponse', () => {
  it('is 200 with the public settings for a complete production env', () => {
    expect(authConfigResponse(prod)).toEqual({
      status: 200,
      body: { google: false, captcha: { enabled: true, siteKey: SITE } },
    })
  })
  it('reports google when both halves are set', () => {
    const r = authConfigResponse({ ...prod, GOOGLE_CLIENT_ID: 'gid-DISTINCT-123456', GOOGLE_CLIENT_SECRET: GSECRET })
    expect(r).toEqual({ status: 200, body: { google: true, captcha: { enabled: true, siteKey: SITE } } })
  })
  it('is 200 for a valid development env with only the URL and the database', () => {
    const env = { BETTER_AUTH_URL: 'http://localhost:5173', DATABASE_URL: 'postgres://postgres@127.0.0.1:5499/x' }
    expect(authConfigResponse(env)).toEqual({ status: 200, body: { google: false, captcha: { enabled: false, siteKey: null } } })
    expect(authConfigResponse(env, false).status).toBe(200)
  })

  it.each([
    ['missing BETTER_AUTH_SECRET', { ...prod, BETTER_AUTH_SECRET: undefined }],
    ['bad BETTER_AUTH_URL', { ...prod, BETTER_AUTH_URL: 'not a url' }],
    ['http BETTER_AUTH_URL in production', { ...prod, BETTER_AUTH_URL: 'http://example.com' }],
    ['missing DATABASE_URL', { ...prod, DATABASE_URL: undefined }],
    ['bad DATABASE_URL', { ...prod, DATABASE_URL: 'mysql://u:p@h/db' }],
    ['missing TURNSTILE_SECRET_KEY in production', { ...prod, TURNSTILE_SECRET_KEY: undefined }],
    ['only the google id', { ...prod, GOOGLE_CLIENT_ID: 'gid-DISTINCT-123456' }],
    ['only the google secret', { ...prod, GOOGLE_CLIENT_SECRET: GSECRET }],
    ['only the gmail user', { ...prod, GMAIL_APP_PASSWORD: undefined }],
    ['an empty env', {}],
  ])('is 404 with the fixed body for %s', (_name, env) => {
    expect(authConfigResponse(env as Record<string, string | undefined>)).toEqual(NOT_SET_UP)
  })

  it('lets ALLOW_NO_CAPTCHA=1 keep a production env without a captcha key usable', () => {
    const r = authConfigResponse({ ...prod, TURNSTILE_SECRET_KEY: undefined, ALLOW_NO_CAPTCHA: '1' })
    expect(r).toEqual({ status: 200, body: { google: false, captcha: { enabled: false, siteKey: null } } })
  })

  it('has an identical 404 body for every kind of invalid env', () => {
    const bodies = [{}, { ...prod, DATABASE_URL: undefined }, { ...prod, BETTER_AUTH_URL: 'x' }, { ...prod, GOOGLE_CLIENT_ID: 'a' }].map((e) =>
      JSON.stringify(authConfigResponse(e as Record<string, string | undefined>)),
    )
    expect(new Set(bodies).size).toBe(1)
  })

  it('uses the isProduction argument when given', () => {
    const noSecret = { BETTER_AUTH_URL: 'http://localhost:5173', DATABASE_URL: DB }
    expect(authConfigResponse(noSecret, false).status).toBe(200)
    expect(authConfigResponse(noSecret, true).status).toBe(404)
  })

  it('never puts a secret, a variable name or the database URL in any response', () => {
    const envs = [prod, { ...prod, BETTER_AUTH_SECRET: 'short' }, { ...prod, TURNSTILE_SECRET_KEY: undefined }, { ...prod, GOOGLE_CLIENT_ID: 'gid' }]
    for (const env of envs) {
      const text = JSON.stringify(authConfigResponse(env as Record<string, string | undefined>))
      for (const v of VALUES) expect(text).not.toContain(v)
      expect(text).not.toMatch(/BETTER_AUTH|DATABASE_URL|TURNSTILE_SECRET|GOOGLE_CLIENT|GMAIL/)
    }
  })
})

describe('authConfigVariableNames', () => {
  it('lists only variable names for an invalid env, never values', () => {
    const names = authConfigVariableNames({ ...prod, BETTER_AUTH_SECRET: 'short', DATABASE_URL: 'mysql://u:LEAK-1@h/db', GOOGLE_CLIENT_ID: 'gid-LEAK-2' })
    expect(names).toEqual(expect.arrayContaining(['BETTER_AUTH_SECRET', 'DATABASE_URL', 'GOOGLE_CLIENT_SECRET']))
    for (const n of names) expect(n).toMatch(/^[A-Z][A-Z0-9_]+$/)
    expect(JSON.stringify(names)).not.toMatch(/LEAK|short/)
  })
  it('is empty for a valid env', () => {
    expect(authConfigVariableNames(prod)).toEqual([])
  })
})
