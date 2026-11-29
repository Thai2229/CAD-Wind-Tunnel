import { describe, expect, it } from 'vitest'
import { describeAuthError } from './authError'

const GENERIC = /something went wrong|try again/i

describe('describeAuthError', () => {
  it.each(['USER_ALREADY_EXISTS', 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL'])('maps %s', (code) => {
    expect(describeAuthError({ code, message: 'x' })).toMatch(/already exists|sign in/i)
  })

  it('maps INVALID_EMAIL_OR_PASSWORD without saying which was wrong', () => {
    const msg = describeAuthError({ code: 'INVALID_EMAIL_OR_PASSWORD', status: 401 })
    expect(msg).toMatch(/incorrect|invalid/i)
    expect(msg).toMatch(/email or password|email and password/i)
    expect(msg).not.toMatch(/password (is|was) (incorrect|wrong|invalid)/i)
    expect(msg).not.toMatch(/(no|unknown) (such )?(user|account)|not found/i)
  })

  it('maps PASSWORD_TOO_SHORT', () => {
    expect(describeAuthError({ code: 'PASSWORD_TOO_SHORT' })).toMatch(/8|short/i)
  })
  it('maps PASSWORD_TOO_LONG', () => {
    expect(describeAuthError({ code: 'PASSWORD_TOO_LONG' })).toMatch(/long|128/i)
  })
  it('maps INVALID_EMAIL', () => {
    expect(describeAuthError({ code: 'INVALID_EMAIL' })).toMatch(/email/i)
  })
  it('maps EMAIL_NOT_VERIFIED', () => {
    expect(describeAuthError({ code: 'EMAIL_NOT_VERIFIED' })).toMatch(/verify/i)
  })
  it('maps status 429', () => {
    expect(describeAuthError({ status: 429, message: 'rate' })).toMatch(/too many|wait/i)
  })

  it('maps network failures to a connection message', () => {
    expect(describeAuthError(new TypeError('anything'))).toMatch(/could not reach|connection/i)
    expect(describeAuthError(new Error('Failed to fetch'))).toMatch(/could not reach|connection/i)
    expect(describeAuthError(new Error('NetworkError when attempting'))).toMatch(/could not reach|connection/i)
    expect(describeAuthError(new Error('Load failed'))).toMatch(/could not reach|connection/i)
  })

  it('gives the generic message for unknown codes without leaking details', () => {
    const raw = 'SELECT * FROM "user" WHERE email = $1 at Object.query (/srv/node_modules/pg/index.js:12:3)'
    const fromObject = describeAuthError({ code: 'SOME_INTERNAL_CODE', message: raw, status: 500 })
    const fromError = describeAuthError(new Error(raw))
    for (const msg of [fromObject, fromError]) {
      expect(msg).toMatch(GENERIC)
      expect(msg).not.toMatch(/SELECT|node_modules|SOME_INTERNAL_CODE|\.js:/)
    }
  })

  it.each([null, undefined, 'a string', 42, {}, []])('gives the generic message for %j', (input) => {
    expect(describeAuthError(input)).toMatch(GENERIC)
  })

  it('never throws, even for hostile objects', () => {
    const hostile = {
      get code(): string {
        throw new Error('boom')
      },
    }
    expect(() => describeAuthError(hostile)).not.toThrow()
    expect(describeAuthError(hostile)).toMatch(GENERIC)
  })
})

describe('describeAuthError with @neon/auth SDK errors', () => {
  it('maps the SDK invalid_credentials error (Better Auth code kept under .error)', () => {
    const sdk = { status: 401, code: 'invalid_credentials', error: { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' } }
    expect(describeAuthError(sdk)).toBe('Incorrect email or password.')
    expect(describeAuthError({ status: 401, code: 'unknown', error: { code: 'INVALID_EMAIL_OR_PASSWORD' } })).toBe(
      'Incorrect email or password.',
    )
  })
  it('maps lower-case SDK codes', () => {
    expect(describeAuthError({ code: 'user_already_exists' })).toMatch(/already exists/i)
    expect(describeAuthError({ code: 'email_not_confirmed' })).toMatch(/verify/i)
    expect(describeAuthError({ code: 'over_request_rate_limit' })).toMatch(/too many/i)
  })
  it('does not trust prototype keys as codes', () => {
    expect(describeAuthError({ code: 'constructor' })).toMatch(/something went wrong/i)
    expect(describeAuthError({ code: 'toString', error: null })).toMatch(/something went wrong/i)
  })
})

