export type AuthConfig = {
  google: boolean
  captcha: { enabled: boolean; siteKey: string | null }
}

// Checks the shape of /api/auth-config. null for anything else, so a static host that answers every path with
// index.html (or any odd reply) never turns the account section on.
export function parseAuthConfig(value: unknown): AuthConfig | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as { google?: unknown; captcha?: { enabled?: unknown; siteKey?: unknown } | null }
  const captcha = v.captcha
  if (typeof v.google !== 'boolean' || typeof captcha !== 'object' || captcha === null) return null
  if (typeof captcha.enabled !== 'boolean') return null
  if (captcha.siteKey !== null && typeof captcha.siteKey !== 'string') return null
  return { google: v.google, captcha: { enabled: captcha.enabled, siteKey: captcha.siteKey } }
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>

// Asks the server which sign-in features exist. Any failure, a slow answer (2 seconds) or a non-JSON reply gives null.
export async function fetchAuthConfig(fetchImpl: FetchLike = (i, o) => fetch(i, o), timeoutMs = 2000): Promise<AuthConfig | null> {
  try {
    const res = await fetchImpl('/api/auth-config', { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) return null
    return parseAuthConfig(await res.json())
  } catch {
    return null
  }
}
