import { describe, expect, it } from 'vitest'
import { maskEmail, readResetParams, resendWaitSeconds } from './authView'

describe('readResetParams', () => {
  it.each(['?view=reset&token=abcd1234', 'view=reset&token=abcd1234', '?token=abcd1234&view=reset', '?view=reset&token=abcd1234&utm=x'])(
    'accepts %s',
    (s) => {
      expect(readResetParams(s)).toEqual({ token: 'abcd1234' })
    },
  )
  it('accepts tokens of 8 and 128 characters with letters, digits, underscore and hyphen', () => {
    expect(readResetParams('?view=reset&token=' + 'a'.repeat(8))).toEqual({ token: 'a'.repeat(8) })
    const t = 'Ab_-9'.repeat(25) + 'xyz'
    expect(t.length).toBe(128)
    expect(readResetParams('?view=reset&token=' + t)).toEqual({ token: t })
  })
  it.each([
    '',
    '?',
    '?view=reset',
    '?token=abcd1234',
    '?view=signin&token=abcd1234',
    '?view=RESET&token=abcd1234',
    '?view=reset&token=abcd123',
    '?view=reset&token=' + 'a'.repeat(129),
    '?view=reset&token=abcd.1234',
    '?view=reset&token=abcd%2F1234',
    '?view=reset&token=abcd%201234',
    '?view=reset&token=%20abcd1234',
    '?view=reset&token=abcd1234%20',
    '?view=reset&token=abcd1234%0A',
    '?view=reset&token=%C3%A9bcd1234',
    '?view=reset&token=',
    '?view=reset&token=abcd1234&token=efgh5678',
    '?view=reset&token=abcd1234&token=abcd1234',
  ])('returns null for %j', (s) => {
    expect(readResetParams(s)).toBeNull()
  })
  it('never throws on non-strings', () => {
    for (const v of [undefined, null, 5, {}]) {
      expect(() => readResetParams(v as unknown as string)).not.toThrow()
      expect(readResetParams(v as unknown as string)).toBeNull()
    }
  })
})

describe('resendWaitSeconds', () => {
  it('is 0 when nothing was sent yet', () => {
    expect(resendWaitSeconds(null, 1_000_000, 60)).toBe(0)
  })
  it('is 0 when the cooldown has elapsed or exactly elapsed', () => {
    expect(resendWaitSeconds(0, 60_000, 60)).toBe(0)
    expect(resendWaitSeconds(0, 120_000, 60)).toBe(0)
  })
  it('rounds the remaining time up to whole seconds', () => {
    expect(resendWaitSeconds(0, 0, 60)).toBe(60)
    expect(resendWaitSeconds(0, 1, 60)).toBe(60)
    expect(resendWaitSeconds(0, 58_500, 60)).toBe(2)
    expect(resendWaitSeconds(0, 59_000, 60)).toBe(1)
    expect(resendWaitSeconds(0, 59_999, 60)).toBe(1)
  })
  it('is never negative, never above the cooldown, and always a whole number', () => {
    for (const [last, now] of [
      [10_000, 5_000],
      [10_000, 10_000],
      [10_000, -1e12],
      [0, 1e15],
      [1.5, 2.25],
    ] as [number, number][]) {
      const s = resendWaitSeconds(last, now, 60)
      expect(Number.isInteger(s)).toBe(true)
      expect(s).toBeGreaterThanOrEqual(0)
      expect(s).toBeLessThanOrEqual(60)
    }
  })
  it('caps at the cooldown when the clock went backwards', () => {
    expect(resendWaitSeconds(10_000, 5_000, 60)).toBe(60)
  })
  it('is 0 for a zero cooldown and never NaN for odd input', () => {
    expect(resendWaitSeconds(0, 0, 0)).toBe(0)
    for (const s of [resendWaitSeconds(NaN, 0, 60), resendWaitSeconds(0, NaN, 60), resendWaitSeconds(0, 0, NaN)]) {
      expect(Number.isNaN(s)).toBe(false)
      expect(s).toBeGreaterThanOrEqual(0)
    }
  })
})

describe('maskEmail', () => {
  it.each([
    ['ada@example.com', 'a**@example.com'],
    ['a@x.io', 'a@x.io'],
    ['bo@x.io', 'b*@x.io'],
    ['zachary.quinn@example.com', 'z************@example.com'],
    ['élan@x.io', 'é***@x.io'],
    ['\u{1F600}ab@x.io', '\u{1F600}**@x.io'],
  ])('masks %s as %s', (input, expected) => {
    expect(maskEmail(input)).toBe(expected)
  })
  it('never throws on garbage and returns a string', () => {
    for (const v of ['', 'garbage', '@', '@x.io', 'a@', 'a@@b', '\n', undefined, null, 5, {}]) {
      expect(() => maskEmail(v as unknown as string)).not.toThrow()
      expect(typeof maskEmail(v as unknown as string)).toBe('string')
    }
  })
  it('does not reveal more than the first letter of the local part', () => {
    expect(maskEmail('secret.name@example.com')).not.toContain('ecret')
  })
})
