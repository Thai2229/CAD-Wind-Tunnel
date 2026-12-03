import { describe, expect, it } from 'vitest'
import { publicAuthConfig } from './publicConfig'

const GSECRET = 'g-secret-DISTINCT-12345'
const GID = 'g-client-id-DISTINCT-67890'
const TSECRET = 'turnstile-secret-DISTINCT-abcde'
const SITE = '0x4AAAAAAAbcdefghij-KL_mn'

describe('publicAuthConfig', () => {
  it('reports nothing enabled for an empty env', () => {
    expect(publicAuthConfig({})).toEqual({ google: false, captcha: { enabled: false, siteKey: null } })
  })
  it('enables google only with both values non-blank', () => {
    expect(publicAuthConfig({ GOOGLE_CLIENT_ID: GID, GOOGLE_CLIENT_SECRET: GSECRET }).google).toBe(true)
    expect(publicAuthConfig({ GOOGLE_CLIENT_ID: GID }).google).toBe(false)
    expect(publicAuthConfig({ GOOGLE_CLIENT_SECRET: GSECRET }).google).toBe(false)
    expect(publicAuthConfig({ GOOGLE_CLIENT_ID: GID, GOOGLE_CLIENT_SECRET: '   ' }).google).toBe(false)
    expect(publicAuthConfig({ GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: GSECRET }).google).toBe(false)
  })
  it('enables the captcha when the secret is non-blank and returns the trimmed site key', () => {
    expect(publicAuthConfig({ TURNSTILE_SECRET_KEY: TSECRET, TURNSTILE_SITE_KEY: `  ${SITE} ` }).captcha).toEqual({
      enabled: true,
      siteKey: SITE,
    })
  })
  it('keeps the captcha enabled with a null site key when the site key is missing or malformed', () => {
    for (const siteKey of [undefined, '', '   ', 'short', 'x'.repeat(101), 'bad key with spaces', 'bad<script>key1', 'a'.repeat(9)]) {
      expect(publicAuthConfig({ TURNSTILE_SECRET_KEY: TSECRET, TURNSTILE_SITE_KEY: siteKey }).captcha).toEqual({
        enabled: true,
        siteKey: null,
      })
    }
  })
  it('accepts site keys of exactly 10 and 100 characters', () => {
    expect(publicAuthConfig({ TURNSTILE_SECRET_KEY: TSECRET, TURNSTILE_SITE_KEY: 'a'.repeat(10) }).captcha.siteKey).toBe('a'.repeat(10))
    expect(publicAuthConfig({ TURNSTILE_SECRET_KEY: TSECRET, TURNSTILE_SITE_KEY: 'a'.repeat(100) }).captcha.siteKey).toBe('a'.repeat(100))
  })
  it('returns a null site key when the captcha is disabled, even if one is set', () => {
    for (const secret of [undefined, '', '  ']) {
      expect(publicAuthConfig({ TURNSTILE_SECRET_KEY: secret, TURNSTILE_SITE_KEY: SITE }).captcha).toEqual({
        enabled: false,
        siteKey: null,
      })
    }
  })
  it('never contains a secret value in the result', () => {
    const r = publicAuthConfig({
      GOOGLE_CLIENT_ID: GID,
      GOOGLE_CLIENT_SECRET: GSECRET,
      TURNSTILE_SECRET_KEY: TSECRET,
      TURNSTILE_SITE_KEY: SITE,
      DATABASE_URL: 'postgres://u:DBPASS-DISTINCT@h/db',
      BETTER_AUTH_SECRET: 'auth-secret-DISTINCT-' + 'x'.repeat(20),
      GMAIL_APP_PASSWORD: 'gmailpassDISTINCT',
    })
    const json = JSON.stringify(r)
    for (const secret of [GID, GSECRET, TSECRET, 'DBPASS-DISTINCT', 'auth-secret-DISTINCT', 'gmailpassDISTINCT']) {
      expect(json).not.toContain(secret)
    }
    expect(Object.keys(r).sort()).toEqual(['captcha', 'google'])
    expect(Object.keys(r.captcha).sort()).toEqual(['enabled', 'siteKey'])
  })
})
