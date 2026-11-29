// Origin (scheme + host + port) of an https URL, for the CSP connect-src list. null for anything else.
export function authOrigin(url: string | undefined | null): string | null {
  if (typeof url !== 'string') return null
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '' || parsed.hostname === '') {
    return null
  }
  return parsed.origin
}
