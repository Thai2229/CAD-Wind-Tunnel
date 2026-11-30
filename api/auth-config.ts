import { publicAuthConfig } from './_lib/publicConfig.js'

// What the browser may know about the auth settings: whether Google sign-in and the Turnstile bot check are on,
// and the public Turnstile site key. Never a secret. Read at request time, not build time.
export default {
  fetch(request: Request): Response {
    if (request.method !== 'GET') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store' } })
    }
    return Response.json(publicAuthConfig(process.env), { headers: { 'Cache-Control': 'no-store' } })
  },
}
