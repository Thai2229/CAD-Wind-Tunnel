import { restoreAuthUrl } from './restoreAuthUrl.js'

// The same request with its original /api/auth/... URL back, or null to refuse it.
export function withRestoredUrl(request: Request): Request | null {
  const url = restoreAuthUrl(request.url)
  if (url === null) {
    return null
  }
  if (url === request.url) {
    return request
  }
  // duplex is required by Node when the body is a stream
  return new Request(url, { method: request.method, headers: request.headers, body: request.body, duplex: 'half' } as RequestInit)
}
