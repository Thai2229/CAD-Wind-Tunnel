import { describe, expect, it } from 'vitest'
import { isAllowedAuthPath } from './authPath'

describe('isAllowedAuthPath', () => {
  it.each([
    '/api/auth/sign-in/email',
    '/api/auth/callback/google',
    '/api/auth/email-otp/verify-email',
    '/api/auth/get-session',
    '/api/auth/reset-password/abc123_TOKEN-x',
    '/api/auth/ok',
    '/api/auth/A',
  ])('allows %s', (p) => {
    expect(isAllowedAuthPath(p)).toBe(true)
  })

  it.each([
    '/api/auth',
    '/api/auth/',
    '/api/auth//sign-up',
    '/api/auth/sign-up//email',
    '/api/auth/sign-up/email/',
    '/api/auth/./x',
    '/api/auth/../x',
    '/api/auth/a.b',
    '/api/auth/a%2Fb',
    '/api/auth/a%2fb',
    '/api/auth/a;b',
    '/api/auth/a b',
    '/api/auth/a\tb',
    '/api/auth/x\n',
    '/api/auth/a\\b',
    '/api/auth/a?b=1',
    '/api/auth/a#b',
    '/api/auth/sign\u2010in/email',
    '/api/auth/\uFF41bc',
    '/api/auth/\u0430bc',
    '/api/auth/a\u2215b',
    '/api/auth/emaıl',
    '/api/other/x',
    '/api/authx/y',
    'api/auth/x',
    '/API/auth/x',
    '/x/api/auth/y',
    '',
  ])('rejects %j', (p) => {
    expect(isAllowedAuthPath(p)).toBe(false)
  })

  it('enforces a total length of 120 characters', () => {
    const prefix = '/api/auth/'
    expect(isAllowedAuthPath(prefix + 'a'.repeat(120 - prefix.length))).toBe(true)
    expect(isAllowedAuthPath(prefix + 'a'.repeat(121 - prefix.length))).toBe(false)
    expect(isAllowedAuthPath(prefix + 'a'.repeat(2800 - prefix.length))).toBe(false)
  })

  it('rejects non-strings without throwing', () => {
    for (const v of [undefined, null, 5, {}, [], ['/api/auth/x']]) {
      expect(() => isAllowedAuthPath(v as unknown as string)).not.toThrow()
      expect(isAllowedAuthPath(v as unknown as string)).toBe(false)
    }
  })
})
