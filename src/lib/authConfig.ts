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

export const FETCH_DEFAULTS = { timeoutMs: 5000, retryDelayMs: 1000 }

type Attempt = { config: AuthConfig | null; retry: boolean }

async function attempt(fetchImpl: FetchLike, timeoutMs: number): Promise<Attempt> {
  try {
    const res = await fetchImpl('/api/auth-config', { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) })
    // 5xx is worth one more try (a cold start); 404 and an HTML page mean this host has no sign-in
    if (res.status >= 500) return { config: null, retry: true }
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) return { config: null, retry: false }
    return { config: parseAuthConfig(await res.json()), retry: false }
  } catch {
    return { config: null, retry: true }
  }
}

// Asks the server which sign-in features exist. A network failure, a timeout (5 seconds) or a 5xx gets one retry
// after 1 second, so a cold start does not hide the account area. Any other failure, or a bad reply, gives null (fail closed).
export async function fetchAuthConfig(
  fetchImpl: FetchLike = (i, o) => fetch(i, o),
  timeoutMs = FETCH_DEFAULTS.timeoutMs,
  retryDelayMs = FETCH_DEFAULTS.retryDelayMs,
): Promise<AuthConfig | null> {
  const first = await attempt(fetchImpl, timeoutMs)
  if (first.config || !first.retry) return first.config
  await new Promise((resolve) => setTimeout(resolve, retryDelayMs))
  return (await attempt(fetchImpl, timeoutMs)).config
}
