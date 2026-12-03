import { authConfigResponse, authConfigVariableNames } from './_lib/publicConfig.js'

let warned = false

// What the browser may know about the auth settings: whether Google sign-in and the Turnstile bot check are on,
// and the public Turnstile site key. Never a secret. Read at request time, not build time.
// When the server settings are incomplete it answers 404, so the Account section stays hidden; the missing
// variable names (never values) are logged once per cold start.
export default {
  fetch(request: Request): Response {
    if (request.method !== 'GET') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store' } })
    }
    const result = authConfigResponse(process.env)
    if (result.status === 404 && !warned) {
      warned = true
      console.warn('Accounts are hidden because the auth settings are incomplete. Check: ' + authConfigVariableNames(process.env).join(', '))
    }
    return Response.json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } })
  },
}
