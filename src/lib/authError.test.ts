import { describe, expect, it } from 'vitest'
import { describeAuthError, isEmailNotVerifiedError } from './authError'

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

describe('describeAuthError, email code, captcha and reset flows', () => {
  it.each(['INVALID_OTP', 'invalid_otp'])('maps %s', (code) => {
    const m = describeAuthError({ code })
    expect(m).toMatch(/code/i)
    expect(m).toMatch(/incorrect|wrong|invalid/i)
  })
  it.each(['OTP_EXPIRED', 'otp_expired'])('maps %s', (code) => {
    const m = describeAuthError({ code })
    expect(m).toMatch(/expired/i)
    expect(m).toMatch(/new code/i)
  })
  it.each(['TOO_MANY_ATTEMPTS', 'too_many_attempts'])('maps %s', (code) => {
    const m = describeAuthError({ code })
    expect(m).toMatch(/too many/i)
    expect(m).toMatch(/new code/i)
  })
  it.each(['MISSING_RESPONSE', 'VERIFICATION_FAILED', 'missing_response', 'verification_failed'])('maps captcha code %s', (code) => {
    expect(describeAuthError({ code })).toMatch(/check|human|robot|bot/i)
  })
  it.each(['INVALID_TOKEN', 'TOKEN_EXPIRED', 'invalid_token', 'token_expired'])('maps reset code %s', (code) => {
    const m = describeAuthError({ code })
    expect(m).toMatch(/link/i)
    expect(m).toMatch(/expired|invalid/i)
  })
  it('finds the code under .error as well', () => {
    expect(describeAuthError({ error: { code: 'OTP_EXPIRED' } })).toMatch(/expired/i)
  })
  it('maps status 503 to a try again later message', () => {
    expect(describeAuthError({ status: 503, message: 'daily cap' })).toMatch(/try again later|unavailable/i)
  })
  it('keeps status 500 generic and never leaks raw server text', () => {
    const raw = 'SELECT * FROM "user" at /srv/node_modules/pg/index.js:12:3'
    for (const e of [{ status: 500, message: raw }, { status: 503, message: raw }, { code: 'INVALID_OTP', message: raw }]) {
      expect(describeAuthError(e)).not.toMatch(/SELECT|node_modules|\.js:/)
    }
    expect(describeAuthError({ status: 500, message: raw })).toMatch(/something went wrong|try again/i)
  })
  it('keeps the existing rate limit and sign-in messages', () => {
    expect(describeAuthError({ status: 429 })).toMatch(/too many|wait/i)
    expect(describeAuthError({ code: 'INVALID_EMAIL_OR_PASSWORD' })).toMatch(/incorrect|invalid/i)
  })
})

describe('isEmailNotVerifiedError', () => {
  it.each([
    [{ code: 'EMAIL_NOT_VERIFIED' }, true],
    [{ code: 'email_not_verified' }, true],
    [{ status: 403, code: 'EMAIL_NOT_VERIFIED' }, true],
    [{ status: 403, code: 'email_not_verified', message: 'x' }, true],
    [{ error: { code: 'EMAIL_NOT_VERIFIED' } }, true],
    [{ status: 403 }, false],
    [{ status: 403, code: 'FORBIDDEN' }, false],
    [{ code: 'INVALID_EMAIL_OR_PASSWORD' }, false],
    [{ code: 'EMAIL_NOT_VERIFIED_X' }, false],
    [{}, false],
    [null, false],
    [undefined, false],
    ['EMAIL_NOT_VERIFIED', false],
    [42, false],
    [new Error('EMAIL_NOT_VERIFIED'), false],
  ] as [unknown, boolean][])('%j gives %s', (e, expected) => {
    expect(isEmailNotVerifiedError(e)).toBe(expected)
  })
  it('never throws, even for hostile objects', () => {
    const hostile = {
      get code(): string {
        throw new Error('boom')
      },
    }
    expect(() => isEmailNotVerifiedError(hostile)).not.toThrow()
    expect(isEmailNotVerifiedError(hostile)).toBe(false)
  })
})

