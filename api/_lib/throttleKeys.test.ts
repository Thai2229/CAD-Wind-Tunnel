import { describe, expect, it } from 'vitest'
import { emailThrottleKey } from './emailKey'
import { THROTTLED_PATHS, throttleRulesFor } from './throttlePolicy'

describe('throttle keys', () => {
  it('every path and rule gives a usable key with action + "-" + rule name', () => {
    expect(THROTTLED_PATHS.length).toBeGreaterThan(0)
    for (const path of THROTTLED_PATHS) {
      const { action, rules } = throttleRulesFor(path)!
      for (const rule of rules) {
        const joined = action + '-' + rule.name
        expect(joined.length).toBeLessThanOrEqual(40)
        expect(emailThrottleKey('a@b.co', joined, 'k'.repeat(16))).not.toBeNull()
      }
    }
  })
})
