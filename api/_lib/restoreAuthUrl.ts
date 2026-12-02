// Behind the vercel.json rewrite the function may see /api/auth?__p=sign-in%2Femail instead of
// /api/auth/sign-in/email. This puts the original URL back for Better Auth. null means refuse.
const BASE = '/api/auth'
const MAX_PATH = 200

function cleanPath(value: string): string[] | null {
  let decoded = ''
  try {
    decoded = decodeURIComponent(value)
  } catch {
    return null
  }
  if (decoded.startsWith('/')) {
    decoded = decoded.slice(1)
  }
  // A '%' left after one decode means it was double-encoded; it is never decoded a second time.
  if (decoded === '' || decoded.length > MAX_PATH || decoded.includes('\\') || decoded.includes('%')) {
    return null
  }
  for (const char of decoded) {
    const code = char.charCodeAt(0)
    if (code < 0x20 || code === 0x7f) {
      return null
    }
  }
  const segments = decoded.split('/')
  if (segments.some((s) => s === '' || s === '.' || s === '..')) {
    return null
  }
  return segments
}

export function restoreAuthUrl(requestUrl: string): string | null {
  let url: URL
  try {
    url = new URL(requestUrl)
  } catch {
    return null
  }
  if (url.pathname.startsWith(BASE + '/') && url.pathname !== BASE + '/') {
    return requestUrl
  }
  if (url.pathname !== BASE && url.pathname !== BASE + '/') {
    return null
  }
  const pieces: string[] = []
  const paths: string[] = []
  const query = url.search.slice(1)
  if (query !== '') {
    for (const piece of query.split('&')) {
      if (piece.split('=')[0] === '__p') {
        paths.push(piece.slice(4))
      } else {
        pieces.push(piece)
      }
    }
  }
  if (paths.length === 0) {
    return requestUrl
  }
  if (paths.length > 1) {
    return null
  }
  const segments = cleanPath(paths[0] ?? '')
  if (segments === null) {
    return null
  }
  let rest = ''
  if (pieces.length > 0) {
    rest = '?' + pieces.join('&')
  }
  return url.origin + BASE + '/' + segments.map(encodeURIComponent).join('/') + rest
}
