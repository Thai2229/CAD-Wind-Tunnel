import { describe, expect, it } from 'vitest'
import { MAIL_DAILY_CAP, MAIL_SENDING_PATHS, throttleRulesFor } from './throttlePolicy'

const TABLE: Record<string, { name: string; max: number; windowSec: number }[]> = {
  '/sign-up/email': [
    { name: 'signup-min', max: 1, windowSec: 60 },
    { name: 'signup-hour', max: 3, windowSec: 3600 },
  ],
  '/email-otp/send-verification-otp': [
    { name: 'otp-send-min', max: 1, windowSec: 60 },
    { name: 'otp-send-hour', max: 5, windowSec: 3600 },
  ],
  '/email-otp/verify-email': [{ name: 'otp-verify-hour', max: 10, windowSec: 3600 }],
  '/sign-in/email': [{ name: 'signin-hour', max: 20, windowSec: 3600 }],
  '/request-password-reset': [
    { name: 'reset-min', max: 1, windowSec: 60 },
    { name: 'reset-hour', max: 3, windowSec: 3600 },
  ],
}

describe('throttleRulesFor', () => {
  it.each(Object.keys(TABLE))('returns the exact rules for %s', (path) => {
    expect(throttleRulesFor(path)!.rules).toEqual(TABLE[path])
  })
  it('gives each path an action usable in an email key, distinct across paths', () => {
    const actions = Object.keys(TABLE).map((p) => throttleRulesFor(p)!.action)
    for (const a of actions) expect(a).toMatch(/^[a-z0-9-]{1,40}$/)
    expect(new Set(actions).size).toBe(actions.length)
  })
  it('uses positive integers and lists the shortest window first', () => {
    for (const path of Object.keys(TABLE)) {
      const { rules } = throttleRulesFor(path)!
      for (const r of rules) {
        expect(Number.isInteger(r.max) && r.max > 0).toBe(true)
        expect(Number.isInteger(r.windowSec) && r.windowSec > 0).toBe(true)
      }
      const windows = rules.map((r) => r.windowSec)
      expect(windows).toEqual([...windows].sort((a, b) => a - b))
    }
  })
  it('has unique rule names', () => {
    const names = Object.keys(TABLE).flatMap((p) => throttleRulesFor(p)!.rules.map((r) => r.name))
    expect(new Set(names).size).toBe(names.length)
  })
  it.each([
    '/sign-up/email/',
    '/Sign-up/email',
    '/sign-up',
    '/sign-up/email?x=1',
    '/api/auth/sign-up/email',
    'sign-up/email',
    '/get-session',
    '/sign-in/social',
    '',
  ])('returns null for %j', (p) => {
    expect(throttleRulesFor(p)).toBeNull()
  })
})

describe('mail policy constants', () => {
  it('caps daily mail at 400', () => {
    expect(MAIL_DAILY_CAP).toBe(400)
  })
  it('lists the mail-sending paths exactly', () => {
    expect([...MAIL_SENDING_PATHS].sort()).toEqual(
      ['/sign-up/email', '/email-otp/send-verification-otp', '/request-password-reset', '/sign-in/email'].sort(),
    )
  })
})
