// Only the paths this app uses shape: /api/auth/ plus one or more plain segments. Checked after URL restoration.
const ALLOWED = /^\/api\/auth\/[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/

export function isAllowedAuthPath(pathname: string): boolean {
  if (typeof pathname !== 'string' || pathname.length > 120) {
    return false
  }
  return ALLOWED.test(pathname)
}
