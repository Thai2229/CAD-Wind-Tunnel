import { emailThrottleKey } from './emailKey.js'

export type ThrottleRule = { name: string; max: number; windowSec: number }

export const MAIL_DAILY_CAP = 400

// Part of the daily total that sign-up and code mails may not use, so reset mails still go out.
export const MAIL_RESET_RESERVED = 100

// Paths that can make us send an email; they count against the daily cap.
export const MAIL_SENDING_PATHS: string[] = [
  '/sign-up/email',
  '/email-otp/send-verification-otp',
  '/request-password-reset',
  '/sign-in/email',
]

const TABLE: Record<string, { action: string; rules: ThrottleRule[] }> = {
  '/sign-up/email': {
    action: 'signup',
    rules: [
      { name: 'signup-min', max: 1, windowSec: 60 },
      { name: 'signup-hour', max: 3, windowSec: 3600 },
    ],
  },
  '/email-otp/send-verification-otp': {
    action: 'otp-send',
    rules: [
      { name: 'otp-send-min', max: 1, windowSec: 60 },
      { name: 'otp-send-hour', max: 5, windowSec: 3600 },
    ],
  },
  '/email-otp/verify-email': {
    action: 'otp-verify',
    rules: [{ name: 'otp-verify-hour', max: 10, windowSec: 3600 }],
  },
  '/sign-in/email': {
    action: 'signin',
    rules: [{ name: 'signin-hour', max: 20, windowSec: 3600 }],
  },
  '/request-password-reset': {
    action: 'reset',
    rules: [
      { name: 'reset-min', max: 1, windowSec: 60 },
      { name: 'reset-hour', max: 3, windowSec: 3600 },
    ],
  },
}

export const THROTTLED_PATHS = Object.keys(TABLE)

// The key is built from action + '-' + rule name and must fit emailThrottleKey's 40 character limit.
// Checked when this file loads, so a too-long name fails at once instead of silently skipping a limit.
for (const path of THROTTLED_PATHS) {
  for (const rule of TABLE[path]?.rules ?? []) {
    if (emailThrottleKey('a@b.co', (TABLE[path]?.action ?? '') + '-' + rule.name, 'x'.repeat(16)) === null) {
      throw new Error('Throttle rule name is not usable in a key: ' + rule.name)
    }
  }
}

export function throttleRulesFor(path: string): { action: string; rules: ThrottleRule[] } | null {
  if (Object.hasOwn(TABLE, path)) {
    return TABLE[path] ?? null
  }
  return null
}
