import { describe, expect, it } from 'vitest'
import { DISABLED_AUTH_PATHS, REQUIRED_AUTH_PATHS } from './disabledPaths'

const REQUIRED = [
  '/sign-up/email',
  '/sign-in/email',
  '/sign-in/social',
  '/callback/:id',
  '/sign-out',
  '/get-session',
  '/request-password-reset',
  '/reset-password',
  '/reset-password/:token',
  '/email-otp/send-verification-otp',
  '/email-otp/verify-email',
  '/ok',
  '/error',
]
const EXISTING_DISABLED = [
  '/sign-in/email-otp',
  '/email-otp/check-verification-otp',
  '/email-otp/request-password-reset',
  '/forget-password/email-otp',
  '/email-otp/reset-password',
  '/email-otp/request-email-change',
  '/email-otp/change-email',
]
const NEW_DISABLED = [
  '/change-password',
  '/update-user',
  '/link-social',
  '/unlink-account',
  '/get-access-token',
  '/refresh-token',
  '/account-info',
  '/verify-password',
  '/list-accounts',
  '/update-session',
  '/list-sessions',
  '/revoke-session',
  '/revoke-sessions',
  '/revoke-other-sessions',
  '/send-verification-email',
  '/verify-email',
  '/delete-user',
  '/change-email',
  '/delete-user/callback',
]

describe('auth path lists', () => {
  it('REQUIRED is exactly the endpoints the app uses', () => {
    expect([...REQUIRED_AUTH_PATHS].sort()).toEqual([...REQUIRED].sort())
  })
  it.each([...EXISTING_DISABLED, ...NEW_DISABLED])('DISABLED contains %s', (p) => {
    expect(DISABLED_AUTH_PATHS).toContain(p)
  })
  it('DISABLED has exactly the existing plus the new entries', () => {
    expect([...DISABLED_AUTH_PATHS].sort()).toEqual([...EXISTING_DISABLED, ...NEW_DISABLED].sort())
  })
  it('every entry starts with a slash and has no duplicates', () => {
    for (const list of [DISABLED_AUTH_PATHS, REQUIRED_AUTH_PATHS]) {
      expect(list.length).toBeGreaterThan(0)
      for (const p of list) expect(p.startsWith('/')).toBe(true)
      expect(new Set(list).size).toBe(list.length)
    }
  })
  it('the two lists do not overlap', () => {
    for (const p of REQUIRED_AUTH_PATHS) expect(DISABLED_AUTH_PATHS).not.toContain(p)
    for (const p of DISABLED_AUTH_PATHS) expect(REQUIRED_AUTH_PATHS).not.toContain(p)
  })
})
