const SEGMENT = /^[A-Za-z0-9_-]+$/

// The path below /api/models as plain segments. Behind the vercel.json rewrite the function sees
// /api/models?__p=<path>, otherwise the original URL. Anything odd gives null.
export function modelsSegments(rawUrl: string): string[] | null {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  let rest = url.pathname
  if (rest !== '/api/models' && !rest.startsWith('/api/models/')) {
    return null
  }
  rest = rest.slice('/api/models'.length)
  const rewritten = url.searchParams.getAll('__p')
  if (rewritten.length > 1 || (rewritten.length === 1 && rest.replace('/', '') !== '')) {
    return null
  }
  if (rewritten.length === 1) {
    rest = '/' + rewritten[0]
  }
  if (rest === '' || rest === '/') {
    return []
  }
  const segments = rest.slice(1).split('/')
  if (!segments.every((segment) => SEGMENT.test(segment))) {
    return null
  }
  return segments
}
