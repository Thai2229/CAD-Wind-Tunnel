import { isProductionRuntime, readAuthEnv } from './authEnv.js'

const SITE_KEY = /^[A-Za-z0-9_-]{10,100}$/

// The part of the server settings the browser may know. Only booleans and the public Turnstile site key,
// never a secret.
export function publicAuthConfig(env: Record<string, string | undefined>): {
  google: boolean
  captcha: { enabled: boolean; siteKey: string | null }
} {
  const google = (env.GOOGLE_CLIENT_ID ?? '').trim() !== '' && (env.GOOGLE_CLIENT_SECRET ?? '').trim() !== ''
  const enabled = (env.TURNSTILE_SECRET_KEY ?? '').trim() !== ''
  let siteKey: string | null = null
  const candidate = (env.TURNSTILE_SITE_KEY ?? '').trim()
  if (enabled && SITE_KEY.test(candidate)) siteKey = candidate
  return { google, captcha: { enabled, siteKey } }
}

type Env = Record<string, string | undefined>

// The browser sees "not set up" and nothing else: no variable names, no values. A 404 is deliberate, because the
// browser probe does not retry it, so the Account section stays hidden while every /api/auth call would fail.
export function authConfigResponse(
  env: Env,
  isProduction: boolean = isProductionRuntime(env),
): { status: 200; body: ReturnType<typeof publicAuthConfig> } | { status: 404; body: { error: string } } {
  if (!readAuthEnv(env, isProduction).ok) {
    return { status: 404, body: { error: 'Accounts are not set up' } }
  }
  return { status: 200, body: publicAuthConfig(env) }
}

// For the server log only: the names of the variables readAuthEnv complains about. Its error texts name variables
// and never carry values.
export function authConfigVariableNames(env: Env, isProduction: boolean = isProductionRuntime(env)): string[] {
  const result = readAuthEnv(env, isProduction)
  if (result.ok) {
    return []
  }
  const names = new Set<string>()
  for (const error of result.errors) {
    for (const name of error.match(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g) ?? []) {
      names.add(name)
    }
  }
  return [...names]
}
