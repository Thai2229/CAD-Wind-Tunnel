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

export const INVALID_LINK_NOTICE = 'This reset link is invalid or has expired. Request a new one.'

const LINK_ERRORS = new Set(['INVALID_TOKEN', 'TOKEN_EXPIRED'])

// Better Auth sends an expired or used link back to /?view=reset&error=INVALID_TOKEN (no token). That deserves a notice.
export function readResetNotice(search: string): string | null {
  if (typeof search !== 'string') return null
  const params = new URLSearchParams(search)
  const errors = params.getAll('error')
  if (params.get('view') !== 'reset' || params.getAll('token').length !== 0 || errors.length !== 1) return null
  if (!LINK_ERRORS.has(errors[0]!)) return null
  return INVALID_LINK_NOTICE
}

// The query string without view, token and error, so a reset token does not stay in the address bar or history.
export function searchWithoutResetParams(search: string): string {
  if (typeof search !== 'string') return ''
  const params = new URLSearchParams(search)
  params.delete('view')
  params.delete('token')
  params.delete('error')
  const rest = params.toString()
  if (rest === '') return ''
  return `?${rest}`
}

export type ResetLink = {
  token: string | null
  notice: string | null
  /** the page was opened from a reset link (a good one or not) */
  fromLink: boolean
  /** the search string to put back in the address bar */
  cleaned: string
}

// Reads a reset link once: the token (if usable), a notice for a dead link, and the cleaned query string.
export function takeResetParams(search: string): ResetLink {
  if (typeof search !== 'string') return { token: null, notice: null, fromLink: false, cleaned: '' }
  const params = new URLSearchParams(search)
  const reset = readResetParams(search)
  return {
    token: reset?.token ?? null,
    notice: readResetNotice(search),
    fromLink: params.get('view') === 'reset',
    cleaned: searchWithoutResetParams(search),
  }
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
