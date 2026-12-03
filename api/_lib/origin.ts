function originOf(value: string): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return null
    }
    return url.origin
  } catch {
    return null
  }
}

// Sessions are cookies, so every route that changes data must pass this first.
export function isAllowedRequestOrigin(
  method: string,
  headers: { get(name: string): string | null },
  allowedOrigin: string,
): boolean {
  const safe = ['GET', 'HEAD', 'OPTIONS']
  if (safe.includes(method.toUpperCase())) {
    return true
  }
  const allowed = originOf(allowedOrigin)
  if (allowed === null) {
    return false
  }
  const origin = headers.get('origin')
  if (origin !== null) {
    return originOf(origin) === allowed
  }
  return headers.get('sec-fetch-site') === 'same-origin'
}
