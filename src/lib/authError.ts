const GENERIC = 'Something went wrong. Try again.'
const NETWORK = 'Could not reach the sign-in service. Check your connection and try again.'

const BY_CODE: Record<string, string> = {
  USER_ALREADY_EXISTS: 'An account with this email already exists. Try signing in instead.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'An account with this email already exists. Try signing in instead.',
  INVALID_EMAIL_OR_PASSWORD: 'Incorrect email or password.',
  PASSWORD_TOO_SHORT: 'Password is too short. Use at least 8 characters.',
  PASSWORD_TOO_LONG: 'Password is too long. Use 128 characters or fewer.',
  INVALID_EMAIL: 'Enter a valid email address.',
  EMAIL_NOT_VERIFIED: 'Verify your email address before signing in.',
  // aliases kept from the earlier Neon Auth client, which renamed Better Auth codes; the current client does not emit
  // them, but they are covered by tests and harmless
  INVALID_CREDENTIALS: 'Incorrect email or password.',
  EMAIL_EXISTS: 'An account with this email already exists. Try signing in instead.',
  EMAIL_ADDRESS_INVALID: 'Enter a valid email address.',
  EMAIL_NOT_CONFIRMED: 'Verify your email address before signing in.',
  WEAK_PASSWORD: 'That password is not accepted. Use at least 8 characters.',
  // email codes, the bot check and password reset links (self-hosted Better Auth)
  INVALID_OTP: 'That code is incorrect. Check the code and try again.',
  OTP_EXPIRED: 'That code has expired. Request a new code.',
  TOO_MANY_ATTEMPTS: 'Too many attempts. Request a new code.',
  MISSING_RESPONSE: 'The bot check did not pass. Try again.',
  VERIFICATION_FAILED: 'The bot check did not pass. Try again.',
  INVALID_TOKEN: 'This reset link is invalid or has expired. Request a new link.',
  TOKEN_EXPIRED: 'This reset link is invalid or has expired. Request a new link.',
}

function lookup(code: unknown): string | undefined {
  if (typeof code !== 'string') return undefined
  const key = code.toUpperCase()
  if (Object.hasOwn(BY_CODE, key)) return BY_CODE[key]
  return undefined
}

// Friendly text for a Better Auth error object or a thrown error. Raw messages are never shown.
export function describeAuthError(error: unknown): string {
  try {
    if (typeof error !== 'object' || error === null) return GENERIC
    const e = error as { code?: unknown; status?: unknown; error?: { code?: unknown } | null }
    // the SDK's own code first, then the Better Auth code it keeps under .error
    const known = lookup(e.code) ?? lookup(e.error?.code)
    if (known) return known
    if (e.status === 503) return 'The service is unavailable right now. Try again later.'
    if (e.status === 429 || e.code === 'over_request_rate_limit') return 'Too many attempts. Wait a moment and try again.'
    if (error instanceof TypeError) return NETWORK
    if (error instanceof Error && /failed to fetch|networkerror|network request failed|load failed/i.test(error.message)) {
      return NETWORK
    }
    return GENERIC
  } catch {
    return GENERIC
  }
}

// True for the 403 the server sends when an unverified account signs in (it has just mailed a new code).
export function isEmailNotVerifiedError(error: unknown): boolean {
  try {
    if (typeof error !== 'object' || error === null) return false
    const e = error as { code?: unknown; error?: { code?: unknown } | null }
    const codes = [e.code, e.error?.code]
    return codes.some((c) => typeof c === 'string' && c.toUpperCase() === 'EMAIL_NOT_VERIFIED')
  } catch {
    return false
  }
}
