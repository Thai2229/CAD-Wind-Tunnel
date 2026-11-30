// Letters, digits and hyphens in dot-separated labels: nothing that could break out of a CSP source list.
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/

// Origin (scheme + host + port) of an https URL, for the CSP connect-src list. null for anything else.
export function authOrigin(url: string | undefined | null): string | null {
  if (typeof url !== 'string') return null
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '' || !HOST.test(parsed.hostname)) {
    return null
  }
  return parsed.origin
}
