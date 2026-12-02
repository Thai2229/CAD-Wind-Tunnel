const SITE_KEY = /^[A-Za-z0-9_-]{10,100}$/

// The part of the server settings the browser may know. Only booleans and the public Turnstile site key,
// never a secret.
export function publicAuthConfig(env: Record<string, string | undefined>): {
  google: boolean
  captcha: { enabled: boolean; siteKey: string | null }
} {
  const google = (env.GOOGLE_CLIENT_ID ?? '').trim() !== '' && (env.GOOGLE_CLIENT_SECRET ?? '').trim() !== ''
  const enabled = (env.TURNSTILE_SECRET_KEY ?? '').trim() !== ''
  let siteKey: string | null = null
  const candidate = (env.TURNSTILE_SITE_KEY ?? '').trim()
  if (enabled && SITE_KEY.test(candidate)) siteKey = candidate
  return { google, captcha: { enabled, siteKey } }
}
