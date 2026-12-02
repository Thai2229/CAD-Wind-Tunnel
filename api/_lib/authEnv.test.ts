import { describe, expect, it } from 'vitest'
import { isProductionRuntime, readAuthEnv } from './authEnv'

const SECRET = 'S3CRET-' + 'x'.repeat(40) + '-DISTINCT'
const DB = 'postgres://dbuser:DBPASS-9f8e7d@db.example.test/neondb?sslmode=require'
const GCLIENT = 'google-client-id-ABC123'
const GSECRET = 'google-client-secret-XYZ789'
const TURN = 'turnstile-secret-QRS456'
const GMAIL = 'ada.sender@gmail.example'
const GPASS = 'abcdEFGHijklMNOP'
const VALUES = [SECRET, DB, 'DBPASS-9f8e7d', GSECRET, TURN, GPASS]

const base = {
  BETTER_AUTH_SECRET: SECRET,
  BETTER_AUTH_URL: 'https://cad-wind-tunnel.vercel.app',
  DATABASE_URL: DB,
  // production needs a captcha key unless this is set; most tests here are not about the captcha
  ALLOW_NO_CAPTCHA: '1',
}

function ok(env: Record<string, string | undefined>, prod: boolean) {
  const r = readAuthEnv(env, prod)
  if (!r.ok) throw new Error('expected ok, got errors: ' + r.errors.join(' | '))
  return r
}
function bad(env: Record<string, string | undefined>, prod: boolean) {
  const r = readAuthEnv(env, prod)
  if (r.ok) throw new Error('expected errors, got ok')
  return r.errors
}
function leaks(strings: string[]) {
  return strings.filter((s) => VALUES.some((v) => s.includes(v)))
}

describe('readAuthEnv basics', () => {
  it('accepts a minimal production env and returns the normalised config', () => {
    const r = ok(base, true)
    expect(r.config.secret).toBe(SECRET)
    expect(r.config.baseUrl).toBe('https://cad-wind-tunnel.vercel.app')
    expect(r.config.databaseUrl).toBe(DB)
    expect(r.config.captcha).toEqual({ enabled: false, secretKey: null })
    expect(r.config.google).toEqual({ enabled: false, clientId: null, clientSecret: null })
  })

  it('trims every value', () => {
    const r = ok(
      {
        BETTER_AUTH_SECRET: `  ${SECRET}  `,
        BETTER_AUTH_URL: '  https://a.example.com  ',
        DATABASE_URL: `  ${DB}\n`,
        TURNSTILE_SECRET_KEY: `  ${TURN} `,
        GOOGLE_CLIENT_ID: ` ${GCLIENT} `,
        GOOGLE_CLIENT_SECRET: ` ${GSECRET} `,
        GMAIL_USER: ` ${GMAIL} `,
        GMAIL_APP_PASSWORD: ` ${GPASS} `,
      },
      true,
    )
    expect(r.config.secret).toBe(SECRET)
    expect(r.config.baseUrl).toBe('https://a.example.com')
    expect(r.config.databaseUrl).toBe(DB)
    expect(r.config.captcha.secretKey).toBe(TURN)
    expect(r.config.google.clientId).toBe(GCLIENT)
    expect(r.config.google.clientSecret).toBe(GSECRET)
    expect(r.config.mail.user).toBe(GMAIL)
    expect(r.config.mail.password).toBe(GPASS)
  })
})

describe('BETTER_AUTH_SECRET', () => {
  it('is required in production', () => {
    expect(bad({ ...base, BETTER_AUTH_SECRET: undefined }, true).join(' ')).toMatch(/BETTER_AUTH_SECRET/)
  })
  it('treats blank as missing in production', () => {
    expect(bad({ ...base, BETTER_AUTH_SECRET: '   ' }, true).join(' ')).toMatch(/BETTER_AUTH_SECRET/)
  })
  it('needs at least 32 characters in production (31 rejected, 32 accepted)', () => {
    const e = bad({ ...base, BETTER_AUTH_SECRET: 'k'.repeat(31) }, true)
    expect(e.join(' ')).toMatch(/BETTER_AUTH_SECRET.*32|32.*BETTER_AUTH_SECRET/)
    expect(ok({ ...base, BETTER_AUTH_SECRET: 'k'.repeat(32) }, true).config.secret).toBe('k'.repeat(32))
  })
  it('is optional outside production: a fixed fake value and a warning are used', () => {
    const a = ok({ ...base, BETTER_AUTH_SECRET: undefined }, false)
    const b = ok({ ...base, BETTER_AUTH_SECRET: '' }, false)
    expect(a.config.secret.length).toBeGreaterThan(0)
    expect(a.config.secret).toBe(b.config.secret)
    expect(a.warnings.join(' ')).toMatch(/BETTER_AUTH_SECRET/)
  })
  it('is not warned about when set outside production', () => {
    expect(ok(base, false).warnings.join(' ')).not.toMatch(/BETTER_AUTH_SECRET/)
  })
  it('still uses a short secret as given outside production', () => {
    expect(ok({ ...base, BETTER_AUTH_SECRET: 'short' }, false).config.secret).toBe('short')
  })
})

describe('BETTER_AUTH_URL', () => {
  it('is required', () => {
    expect(bad({ ...base, BETTER_AUTH_URL: undefined }, true).join(' ')).toMatch(/BETTER_AUTH_URL/)
    expect(bad({ ...base, BETTER_AUTH_URL: '  ' }, false).join(' ')).toMatch(/BETTER_AUTH_URL/)
  })
  it('is normalised to its origin: no path, no trailing slash, lower-case host', () => {
    expect(ok({ ...base, BETTER_AUTH_URL: 'HTTPS://Cad-Wind.Example.COM/some/path/?q=1#h' }, true).config.baseUrl).toBe(
      'https://cad-wind.example.com',
    )
    expect(ok({ ...base, BETTER_AUTH_URL: 'https://example.com:8443/' }, true).config.baseUrl).toBe(
      'https://example.com:8443',
    )
  })
  it.each(['not a url', 'example.com', 'javascript:alert(1)', 'ftp://example.com', 'https://'])(
    'rejects garbage %j',
    (v) => {
      expect(bad({ ...base, BETTER_AUTH_URL: v }, false).join(' ')).toMatch(/BETTER_AUTH_URL/)
      expect(bad({ ...base, BETTER_AUTH_URL: v }, true).join(' ')).toMatch(/BETTER_AUTH_URL/)
    },
  )
  it('requires https in production', () => {
    expect(bad({ ...base, BETTER_AUTH_URL: 'http://example.com' }, true).join(' ')).toMatch(/BETTER_AUTH_URL.*https|https.*BETTER_AUTH_URL/)
  })
  it.each(['http://localhost', 'http://localhost:5173', 'http://127.0.0.1:3000/x', 'http://LOCALHOST:8080/'])(
    'accepts %s only outside production',
    (v) => {
      expect(ok({ ...base, BETTER_AUTH_URL: v }, false).config.baseUrl).toMatch(/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/)
      expect(bad({ ...base, BETTER_AUTH_URL: v }, true).join(' ')).toMatch(/BETTER_AUTH_URL/)
    },
  )
  it('accepts https outside production too', () => {
    expect(ok({ ...base, BETTER_AUTH_URL: 'https://preview.example.com/x' }, false).config.baseUrl).toBe(
      'https://preview.example.com',
    )
  })
  it.each(['http://example.com', 'http://localhost.evil.com', 'http://127.0.0.1.evil.com'])(
    'rejects non-local http %s outside production',
    (v) => {
      expect(bad({ ...base, BETTER_AUTH_URL: v }, false).join(' ')).toMatch(/BETTER_AUTH_URL/)
    },
  )
})

describe('DATABASE_URL', () => {
  it('is required', () => {
    expect(bad({ ...base, DATABASE_URL: undefined }, true).join(' ')).toMatch(/DATABASE_URL/)
    expect(bad({ ...base, DATABASE_URL: ' ' }, false).join(' ')).toMatch(/DATABASE_URL/)
  })
  it.each(['postgres://u:p@h/db', 'postgresql://u:p@h/db'])('accepts %s', (v) => {
    expect(ok({ ...base, DATABASE_URL: v }, true).config.databaseUrl).toBe(v)
  })
  it.each(['mysql://u:LEAKME-1@h/db', 'http://u:LEAKME-1@h/db', 'LEAKME-1', 'POSTGRES://u:LEAKME-1@h/db'])(
    'rejects %s without echoing it',
    (v) => {
      const e = bad({ ...base, DATABASE_URL: v }, true)
      expect(e.join(' ')).toMatch(/DATABASE_URL/)
      expect(e.join(' ')).not.toContain('LEAKME-1')
    },
  )
})

describe('captcha', () => {
  it('is enabled when TURNSTILE_SECRET_KEY is non-blank', () => {
    const r = ok({ ...base, TURNSTILE_SECRET_KEY: TURN }, true)
    expect(r.config.captcha).toEqual({ enabled: true, secretKey: TURN })
    expect(r.warnings.join(' ')).not.toMatch(/TURNSTILE/)
  })
  it.each([undefined, '', '   '])('is disabled with a warning when %j', (v) => {
    const r = ok({ ...base, TURNSTILE_SECRET_KEY: v }, true) // base sets ALLOW_NO_CAPTCHA
    expect(r.config.captcha).toEqual({ enabled: false, secretKey: null })
    expect(r.warnings.join(' ')).toMatch(/TURNSTILE/)
  })
})

describe('google', () => {
  it('is enabled when both are set', () => {
    expect(ok({ ...base, GOOGLE_CLIENT_ID: GCLIENT, GOOGLE_CLIENT_SECRET: GSECRET }, true).config.google).toEqual({
      enabled: true,
      clientId: GCLIENT,
      clientSecret: GSECRET,
    })
  })
  it('is disabled with neither, blank counts as missing', () => {
    expect(ok({ ...base, GOOGLE_CLIENT_ID: ' ', GOOGLE_CLIENT_SECRET: '' }, true).config.google.enabled).toBe(false)
  })
  it('errors naming the missing secret when only the id is set', () => {
    const e = bad({ ...base, GOOGLE_CLIENT_ID: GCLIENT }, true)
    expect(e.join(' ')).toMatch(/GOOGLE_CLIENT_SECRET/)
    expect(leaks(e)).toEqual([])
  })
  it('errors naming the missing id when only the secret is set', () => {
    const e = bad({ ...base, GOOGLE_CLIENT_SECRET: GSECRET }, false)
    expect(e.join(' ')).toMatch(/GOOGLE_CLIENT_ID/)
    expect(leaks(e)).toEqual([])
  })
  it('treats a whitespace-only half as missing', () => {
    expect(bad({ ...base, GOOGLE_CLIENT_ID: GCLIENT, GOOGLE_CLIENT_SECRET: '   ' }, true).join(' ')).toMatch(
      /GOOGLE_CLIENT_SECRET/,
    )
  })
})

describe('mail', () => {
  it('uses smtp when both are set and strips spaces from the app password', () => {
    const r = ok({ ...base, GMAIL_USER: GMAIL, GMAIL_APP_PASSWORD: 'abcd EFGH\tijkl\nMNOP' }, true)
    expect(r.config.mail).toEqual({ mode: 'smtp', user: GMAIL, password: GPASS })
    expect(r.warnings.join(' ')).not.toMatch(/GMAIL/)
  })
  it('errors naming the missing app password when only the user is set', () => {
    const e = bad({ ...base, GMAIL_USER: GMAIL }, true)
    expect(e.join(' ')).toMatch(/GMAIL_APP_PASSWORD/)
  })
  it('errors naming the missing user when only the app password is set, without echoing it', () => {
    const e = bad({ ...base, GMAIL_APP_PASSWORD: GPASS }, false)
    expect(e.join(' ')).toMatch(/GMAIL_USER/)
    expect(leaks(e)).toEqual([])
  })
  it('treats an app password of only spaces as missing', () => {
    expect(bad({ ...base, GMAIL_USER: GMAIL, GMAIL_APP_PASSWORD: '    ' }, true).join(' ')).toMatch(
      /GMAIL_APP_PASSWORD/,
    )
  })
  it('uses console mode outside production when neither is set', () => {
    const r = ok(base, false)
    expect(r.config.mail).toEqual({ mode: 'console', user: null, password: null })
  })
  it('uses none mode with a warning in production when neither is set', () => {
    const r = ok(base, true)
    expect(r.config.mail).toEqual({ mode: 'none', user: null, password: null })
    expect(r.warnings.join(' ')).toMatch(/GMAIL|mail/i)
  })
})

describe('error accumulation and secrecy', () => {
  it('reports several errors at once', () => {
    const e = bad(
      {
        BETTER_AUTH_SECRET: 'short',
        BETTER_AUTH_URL: 'http://example.com',
        DATABASE_URL: 'mysql://x',
        GOOGLE_CLIENT_ID: GCLIENT,
        GMAIL_APP_PASSWORD: GPASS,
      },
      true,
    )
    const all = e.join(' ')
    for (const name of ['BETTER_AUTH_SECRET', 'BETTER_AUTH_URL', 'DATABASE_URL', 'GOOGLE_CLIENT_SECRET', 'GMAIL_USER']) {
      expect(all).toContain(name)
    }
    expect(e.length).toBeGreaterThanOrEqual(5)
  })
  it('never puts a secret value in any error or warning', () => {
    const envs: Record<string, string | undefined>[] = [
      { ...base, BETTER_AUTH_SECRET: 'x' + SECRET.slice(0, 20), BETTER_AUTH_URL: 'nope', GOOGLE_CLIENT_SECRET: GSECRET, GMAIL_APP_PASSWORD: GPASS },
      { ...base, DATABASE_URL: DB.replace('postgres://', 'mysql://'), TURNSTILE_SECRET_KEY: TURN },
      { ...base, TURNSTILE_SECRET_KEY: TURN, GMAIL_USER: GMAIL, GMAIL_APP_PASSWORD: GPASS, GOOGLE_CLIENT_ID: GCLIENT, GOOGLE_CLIENT_SECRET: GSECRET },
      { ...base, BETTER_AUTH_SECRET: undefined, TURNSTILE_SECRET_KEY: TURN },
    ]
    for (const env of envs) {
      for (const prod of [true, false]) {
        const r = readAuthEnv(env, prod)
        const strings = r.ok ? r.warnings : r.errors
        expect(leaks(strings)).toEqual([])
        if (!r.ok) expect(r.errors.length).toBeGreaterThan(0)
      }
    }
  })
})

describe('captcha in production', () => {
  const noCaptcha = { ...base, ALLOW_NO_CAPTCHA: undefined }

  it.each([undefined, '', '   '])('is an error naming only the variable when the key is %j', (v) => {
    const e = bad({ ...noCaptcha, TURNSTILE_SECRET_KEY: v }, true)
    expect(e.join(' ')).toMatch(/TURNSTILE_SECRET_KEY/)
    expect(leaks(e)).toEqual([])
  })
  it('stays a warning outside production', () => {
    const r = ok({ ...noCaptcha, TURNSTILE_SECRET_KEY: undefined }, false)
    expect(r.config.captcha).toEqual({ enabled: false, secretKey: null })
    expect(r.warnings.join(' ')).toMatch(/TURNSTILE/)
  })
  it.each(['1', ' 1 ', '\t1\n'])('ALLOW_NO_CAPTCHA %j downgrades it to a warning in production', (v) => {
    const r = ok({ ...noCaptcha, ALLOW_NO_CAPTCHA: v }, true)
    expect(r.config.captcha.enabled).toBe(false)
    expect(r.warnings.join(' ')).toMatch(/TURNSTILE/)
  })
  it.each(['0', 'true', 'yes', '11', '', 'TRUE', 'on'])('ALLOW_NO_CAPTCHA %j does not downgrade the error', (v) => {
    expect(bad({ ...noCaptcha, ALLOW_NO_CAPTCHA: v }, true).join(' ')).toMatch(/TURNSTILE_SECRET_KEY/)
  })
  it('does not need the opt-out when a key is set', () => {
    expect(ok({ ...noCaptcha, TURNSTILE_SECRET_KEY: TURN }, true).config.captcha.enabled).toBe(true)
  })
  it('adds the captcha error to the other errors', () => {
    const e = bad({ ...noCaptcha, DATABASE_URL: undefined }, true)
    expect(e.join(' ')).toMatch(/DATABASE_URL/)
    expect(e.join(' ')).toMatch(/TURNSTILE_SECRET_KEY/)
  })
})

describe('isProductionRuntime', () => {
  it.each([
    [{ VERCEL_ENV: 'production' }, true],
    [{ NODE_ENV: 'production' }, true],
    [{ VERCEL: '1' }, true],
    [{ VERCEL: '1', VERCEL_ENV: 'preview' }, true],
    [{ VERCEL: 'anything' }, true],
    [{ VERCEL_ENV: 'production', NODE_ENV: 'development' }, true],
    [{}, false],
    [{ NODE_ENV: 'development' }, false],
    [{ NODE_ENV: 'test' }, false],
    [{ VERCEL_ENV: 'development' }, false],
    [{ VERCEL: '' }, false],
    [{ VERCEL: '   ' }, false],
    [{ VERCEL: undefined, NODE_ENV: undefined }, false],
  ] as [Record<string, string | undefined>, boolean][])('%j gives %s', (env, expected) => {
    expect(isProductionRuntime(env)).toBe(expected)
  })
})
