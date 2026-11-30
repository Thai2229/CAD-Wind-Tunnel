export type AuthConfig = {
  secret: string
  baseUrl: string
  databaseUrl: string
  captcha: { enabled: boolean; secretKey: string | null }
  google: { enabled: boolean; clientId: string | null; clientSecret: string | null }
  mail: { mode: 'smtp' | 'console' | 'none'; user: string | null; password: string | null }
  // Tests only; readAuthEnv never sets it, so MAIL_DAILY_CAP applies.
  mailDailyCap?: number
}

// Only for local work without a secret; never accepted in production.
const DEV_SECRET = 'dev-only-insecure-secret-not-for-production-use'

function clean(value: string | undefined): string {
  if (value === undefined) {
    return ''
  }
  return value.trim()
}

// Error and warning texts name variables only, never their values.
export function readAuthEnv(
  env: Record<string, string | undefined>,
  isProduction: boolean,
): { ok: true; config: AuthConfig; warnings: string[] } | { ok: false; errors: string[] } {
  const errors: string[] = []
  const warnings: string[] = []

  let secret = clean(env.BETTER_AUTH_SECRET)
  if (secret === '' && isProduction) {
    errors.push('BETTER_AUTH_SECRET is required in production')
  }
  if (secret !== '' && secret.length < 32 && isProduction) {
    errors.push('BETTER_AUTH_SECRET must be at least 32 characters in production')
  }
  if (secret === '' && !isProduction) {
    warnings.push('BETTER_AUTH_SECRET is not set, so an insecure development secret is used')
    secret = DEV_SECRET
  }

  let baseUrl = ''
  const rawUrl = clean(env.BETTER_AUTH_URL)
  if (rawUrl === '') {
    errors.push('BETTER_AUTH_URL is required')
  } else {
    let url: URL | null = null
    try {
      url = new URL(rawUrl)
    } catch {
      errors.push('BETTER_AUTH_URL must be an http(s) URL such as https://example.com')
    }
    if (url) {
      const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        errors.push('BETTER_AUTH_URL must be an http(s) URL such as https://example.com')
      } else if (url.protocol === 'http:' && (isProduction || !local)) {
        errors.push('BETTER_AUTH_URL must use https (http is only allowed for localhost outside production)')
      } else {
        baseUrl = url.origin
      }
    }
  }

  const databaseUrl = clean(env.DATABASE_URL)
  if (databaseUrl === '') {
    errors.push('DATABASE_URL is required')
  } else if (!databaseUrl.startsWith('postgres://') && !databaseUrl.startsWith('postgresql://')) {
    errors.push('DATABASE_URL must start with postgres:// or postgresql://')
  }

  const turnstile = clean(env.TURNSTILE_SECRET_KEY)
  let captcha: AuthConfig['captcha'] = { enabled: true, secretKey: turnstile }
  if (turnstile === '') {
    captcha = { enabled: false, secretKey: null }
    if (isProduction && clean(env.ALLOW_NO_CAPTCHA) !== '1') {
      errors.push('TURNSTILE_SECRET_KEY is required in production (ALLOW_NO_CAPTCHA=1 turns the bot check off on purpose)')
    }
    warnings.push('TURNSTILE_SECRET_KEY is not set, so sign-up has no bot check')
  }

  const clientId = clean(env.GOOGLE_CLIENT_ID)
  const clientSecret = clean(env.GOOGLE_CLIENT_SECRET)
  let google: AuthConfig['google'] = { enabled: false, clientId: null, clientSecret: null }
  if (clientId !== '' && clientSecret !== '') {
    google = { enabled: true, clientId, clientSecret }
  } else if (clientId !== '') {
    errors.push('GOOGLE_CLIENT_SECRET is required when GOOGLE_CLIENT_ID is set')
  } else if (clientSecret !== '') {
    errors.push('GOOGLE_CLIENT_ID is required when GOOGLE_CLIENT_SECRET is set')
  }

  const mailUser = clean(env.GMAIL_USER)
  // Google shows app passwords in groups of four with spaces
  const mailPassword = clean(env.GMAIL_APP_PASSWORD).replace(/\s/g, '')
  let mail: AuthConfig['mail'] = { mode: 'smtp', user: mailUser, password: mailPassword }
  if (mailUser !== '' && mailPassword === '') {
    errors.push('GMAIL_APP_PASSWORD is required when GMAIL_USER is set')
  } else if (mailUser === '' && mailPassword !== '') {
    errors.push('GMAIL_USER is required when GMAIL_APP_PASSWORD is set')
  } else if (mailUser === '') {
    if (isProduction) {
      mail = { mode: 'none', user: null, password: null }
      warnings.push('GMAIL_USER / GMAIL_APP_PASSWORD are not set, so no email can be sent and sign-up will fail')
    } else {
      mail = { mode: 'console', user: null, password: null }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors }
  }
  return {
    ok: true,
    config: { secret, baseUrl, databaseUrl, captcha, google, mail },
    warnings,
  }
}

// Vercel previews count as production: same https, secret and mail rules as the live site.
export function isProductionRuntime(env: Record<string, string | undefined>): boolean {
  if (env.VERCEL_ENV === 'production' || env.NODE_ENV === 'production') {
    return true
  }
  return clean(env.VERCEL) !== ''
}
