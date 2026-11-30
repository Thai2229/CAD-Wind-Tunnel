// Endpoints Better Auth offers that this app does not use, so they answer 404.
// To turn one on, remove it here and give it its own throttle rule and tests.
export const DISABLED_AUTH_PATHS: string[] = [
  '/sign-in/email-otp',
  '/email-otp/check-verification-otp',
  '/email-otp/request-password-reset',
  '/forget-password/email-otp',
  '/email-otp/reset-password',
  '/email-otp/request-email-change',
  '/email-otp/change-email',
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

// Endpoints the app needs; a test checks each one is reachable.
export const REQUIRED_AUTH_PATHS: string[] = [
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

const EXACT_ROUTES = new Set(REQUIRED_AUTH_PATHS.filter((p) => !p.includes(':')))
const RESET_TOKEN_ROUTE = /^\/reset-password\/[A-Za-z0-9_-]{8,128}$/

// A path below /api/auth that the app really uses: the exact required paths, the Google callback
// only (not any provider id) and a reset link with a plausible token. Anything else is refused up front.
export function matchesKnownAuthRoute(path: string): boolean {
  if (typeof path !== 'string') {
    return false
  }
  if (EXACT_ROUTES.has(path) || path === '/callback/google') {
    return true
  }
  return RESET_TOKEN_ROUTE.test(path)
}
