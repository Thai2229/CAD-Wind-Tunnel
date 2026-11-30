export type AuthView = 'signin' | 'signup' | 'verify' | 'forgot' | 'reset'

const TOKEN = /^[A-Za-z0-9_-]{8,128}$/

// The reset link opens /?view=reset&token=...; anything else (a missing, repeated or odd token) is not a reset page.
export function readResetParams(search: string): { token: string } | null {
  if (typeof search !== 'string') return null
  const params = new URLSearchParams(search)
  const tokens = params.getAll('token')
  if (params.get('view') !== 'reset' || tokens.length !== 1) return null
  const token = tokens[0]!
  if (!TOKEN.test(token)) return null
  return { token }
}

// Whole seconds left before a code can be requested again; never negative, never above the cooldown.
export function resendWaitSeconds(lastSentMs: number | null, nowMs: number, cooldownSec: number): number {
  if (lastSentMs === null) return 0
  const remainingMs = lastSentMs + cooldownSec * 1000 - nowMs
  if (!Number.isFinite(remainingMs) || !Number.isFinite(cooldownSec)) return 0
  return Math.min(Math.max(Math.ceil(remainingMs / 1000), 0), Math.max(cooldownSec, 0))
}

// Shows the first character of the local part and stars for the rest: ada@example.com -> a**@example.com.
export function maskEmail(email: string): string {
  if (typeof email !== 'string') return ''
  const at = email.indexOf('@')
  if (at < 1) return ''
  const [first = '', ...rest] = [...email.slice(0, at)]
  return `${first}${'*'.repeat(rest.length)}${email.slice(at)}`
}
