import { isAllowedAuthPath } from './authPath.js'
import { matchesKnownAuthRoute } from './disabledPaths.js'
import { restoreAuthUrl } from './restoreAuthUrl.js'

export const MAX_BODY_BYTES = 10 * 1024
const MAX_EMAIL_LENGTH = 254

function bad(): Response {
  return Response.json({ error: 'Bad request' }, { status: 400 })
}

// Reads at most max bytes; null means the body is bigger, whatever its content-length says.
export async function readCapped(body: ReadableStream<Uint8Array> | null, max = MAX_BODY_BYTES): Promise<Uint8Array | null> {
  if (body === null) {
    return new Uint8Array(0)
  }
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    total += value.length
    if (total > max) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

// Everything Better Auth should not see is refused here, before it can create rate-limit rows or call the captcha:
// a path that is not a plain /api/auth/... one (after restoring the original URL), a body over 10 KB, a too-long email.
// The result is the same request with its original URL and a bounded body, or a 400 response.
export async function guardRequest(request: Request): Promise<Request | Response> {
  const url = restoreAuthUrl(request.url)
  if (url === null) {
    return bad()
  }
  const pathname = new URL(url).pathname
  if (!isAllowedAuthPath(pathname) || !matchesKnownAuthRoute(pathname.slice('/api/auth'.length))) {
    return bad()
  }
  if (request.method === 'GET' || request.method === 'HEAD') {
    if (url === request.url) {
      return request
    }
    return new Request(url, { method: request.method, headers: request.headers })
  }
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (declared > MAX_BODY_BYTES) {
    return bad()
  }
  const bytes = await readCapped(request.body)
  if (bytes === null) {
    return bad()
  }
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes))
    const email = (parsed as { email?: unknown } | null)?.email
    if (typeof email === 'string' && email.length > MAX_EMAIL_LENGTH) {
      return bad()
    }
  } catch {
    // not JSON: Better Auth decides what to do with it
  }
  const headers = new Headers(request.headers)
  headers.delete('content-length')
  // Better Auth only skips parsing when the body is null, so an empty body must stay empty
  if (bytes.length === 0) {
    return new Request(url, { method: request.method, headers })
  }
  return new Request(url, { method: request.method, headers, body: bytes })
}
