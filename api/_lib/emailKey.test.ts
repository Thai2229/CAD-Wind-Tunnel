import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { emailThrottleKey } from './emailKey'

const SECRET = 'a-throttle-secret-0123456789'

describe('emailThrottleKey', () => {
  it('matches a known-answer HMAC-SHA256 vector', () => {
    const expected = createHmac('sha256', SECRET).update('ada@example.com').digest('hex')
    expect(emailThrottleKey('ada@example.com', 'signup-min', SECRET)).toBe('signup-min:' + expected)
  })
  it('is stable for the same input', () => {
    expect(emailThrottleKey('a@b.co', 'x', SECRET)).toBe(emailThrottleKey('a@b.co', 'x', SECRET))
  })
  it('ignores case and surrounding whitespace', () => {
    const k = emailThrottleKey('ada@example.com', 'x', SECRET)
    expect(k).not.toBeNull()
    expect(emailThrottleKey('  Ada@Example.COM \n', 'x', SECRET)).toBe(k)
  })
  it('differs by action, secret and address', () => {
    const k = emailThrottleKey('ada@example.com', 'x', SECRET)
    expect(emailThrottleKey('ada@example.com', 'y', SECRET)).not.toBe(k)
    expect(emailThrottleKey('ada@example.com', 'x', SECRET + '!')).not.toBe(k)
    expect(emailThrottleKey('bob@example.com', 'x', SECRET)).not.toBe(k)
  })
  it('has the action prefix and a fixed-length hex digest, never the email or domain', () => {
    for (const email of ['a@b.co', 'zachary.quinn@example.com', 'a-much-longer.local.part+tag@sub.example.com']) {
      const k = emailThrottleKey(email, 'otp-send-min', SECRET)!
      expect(k).toMatch(/^otp-send-min:[0-9a-f]{64}$/)
      expect(k).not.toContain(email.toLowerCase())
      expect(k).not.toContain('example')
    }
  })
  it('never contains a long, non-hex local part', () => {
    // a short or hex-only local part could appear in a hex digest by chance, so only check a long one with non-hex letters
    for (const local of ['zachary.quinn', 'wyatt.thompson+tag']) {
      expect(local.length).toBeGreaterThanOrEqual(8)
      expect(/[^0-9a-f]/.test(local)).toBe(true)
      expect(emailThrottleKey(`${local}@example.com`, 'otp-send-min', SECRET)!).not.toContain(local)
    }
  })
  it('accepts an action built as <action>-<rule name> with hyphens', () => {
    expect(emailThrottleKey('a@b.co', 'otp-send-min', SECRET)).not.toBeNull()
    expect(emailThrottleKey('a@b.co', 'email-otp-send-verification-otp-otp-send-hour', SECRET)).toBeNull()
    expect(emailThrottleKey('a@b.co', 'send-verification-otp-otp-send-hour', SECRET)).not.toBeNull()
  })
  it('accepts a 254 character address and rejects 255', () => {
    const make = (n: number) => 'a'.repeat(n - '@example.com'.length) + '@example.com'
    expect(emailThrottleKey(make(254), 'x', SECRET)).not.toBeNull()
    expect(emailThrottleKey(make(255), 'x', SECRET)).toBeNull()
  })
  it.each(['', 'nope', 'a@@b.com', 'a@b@c.com', '@b.com', 'a@', 'a b@c.com', 'a@b .com', 'a\u0000@b.com', 'a\u0007@b.com', 'a\n@b.com', 'a@b\tc.com', 'a\u2028@b.com'])(
    'returns null for the implausible email %j',
    (email) => {
      expect(emailThrottleKey(email, 'x', SECRET)).toBeNull()
    },
  )
  it.each(['', 'Signup', 'sign_up', 'a b', 'a:b', 'x'.repeat(41), 'é'])('returns null for the bad action %j', (action) => {
    expect(emailThrottleKey('a@b.co', action, SECRET)).toBeNull()
  })
  it('accepts actions of 1 and 40 characters', () => {
    expect(emailThrottleKey('a@b.co', 'x', SECRET)).not.toBeNull()
    expect(emailThrottleKey('a@b.co', 'x'.repeat(40), SECRET)).not.toBeNull()
    expect(emailThrottleKey('a@b.co', 'a1-b2', SECRET)).not.toBeNull()
  })
  it('requires a secret of at least 16 characters', () => {
    expect(emailThrottleKey('a@b.co', 'x', 'k'.repeat(15))).toBeNull()
    expect(emailThrottleKey('a@b.co', 'x', 'k'.repeat(16))).not.toBeNull()
    expect(emailThrottleKey('a@b.co', 'x', '')).toBeNull()
  })
  it('never throws on non-string input', () => {
    for (const v of [undefined, null, 5, {}]) {
      expect(() => emailThrottleKey(v as unknown as string, 'x', SECRET)).not.toThrow()
      expect(emailThrottleKey(v as unknown as string, 'x', SECRET)).toBeNull()
    }
  })
})
