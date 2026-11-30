import { waitUntil } from '@vercel/functions'
import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api'
import { captcha, emailOTP } from 'better-auth/plugins'
import { Pool } from 'pg'
import { isProductionRuntime, readAuthEnv, type AuthConfig } from './authEnv.js'
import { DISABLED_AUTH_PATHS } from './disabledPaths.js'
import { emailThrottleKey } from './emailKey.js'
import { buildPasswordResetEmail, buildVerificationEmail } from './mailer.js'
import { makeSendMail, type SendMail } from './sendMail.js'
import { consume, peek } from './throttle.js'
import { MAIL_DAILY_CAP, MAIL_SENDING_PATHS, throttleRulesFor } from './throttlePolicy.js'

const DAY_SEC = 24 * 60 * 60
const VERIFY_PATH = '/email-otp/verify-email'
const SEND_OTP_PATH = '/email-otp/send-verification-otp'
const FAILED_VERIFY = { name: 'fail', max: 10, windowSec: 3600 }
// Sign-in sends a code only to unverified accounts; refusing it at the cap would lock everyone out,
// so it is counted but never refused (the send is skipped instead).
const MAIL_REFUSE_PATHS = MAIL_SENDING_PATHS.filter((p) => p !== '/sign-in/email')

// Names are only ever shown as text, but there is no reason to accept huge ones
function checkName(name: unknown) {
  if (typeof name !== 'string' || name.trim() === '' || name.length > 100) {
    throw new APIError('BAD_REQUEST', { message: 'Name must be 1 to 100 characters' })
  }
}

// Only Google sign-in creates accounts with tokens, and nothing here uses them, so none are kept.
function withoutTokens<T extends object>(account: T) {
  return {
    data: {
      ...account,
      accessToken: null,
      refreshToken: null,
      idToken: null,
      accessTokenExpiresAt: null,
      refreshTokenExpiresAt: null,
    },
  }
}

type GuardOptions = {
  pool: Pool
  config: AuthConfig
  dayKey: () => string
}

// Checks that run before and after Better Auth's own sign-up and code endpoints. It is a plugin placed
// after the captcha plugin because Better Auth runs options.hooks.before first and plugin hooks in
// array order; this way bots cannot use any of it to learn which emails are registered.
function guardPlugin({ pool, config, dayKey }: GuardOptions) {
  const cap = config.mailDailyCap ?? MAIL_DAILY_CAP
  const tooMany = () => new APIError('TOO_MANY_REQUESTS', { message: 'Too many requests. Please try again later.' })

  return {
    id: 'auth-guard',
    hooks: {
      before: [
        {
          matcher: (ctx: { path?: string }) => throttleRulesFor(ctx.path ?? '') !== null,
          handler: createAuthMiddleware(async (ctx) => {
            const path = ctx.path
            // Better Auth sends the code in the background and swallows errors, so without a mailer
            // fail here, before an account that can never be confirmed is created.
            if (path === '/sign-up/email' && config.mail.mode === 'none') {
              throw new APIError('INTERNAL_SERVER_ERROR', { message: 'Email is not configured' })
            }
            if (MAIL_REFUSE_PATHS.includes(path) && (await peek(pool, dayKey(), DAY_SEC)) >= cap) {
              console.error('auth mail daily cap reached, mail refused')
              throw new APIError('SERVICE_UNAVAILABLE', { message: 'Email is temporarily unavailable. Try again later.' })
            }

            let email = ''
            if (typeof ctx.body?.email === 'string') {
              email = ctx.body.email.trim().toLowerCase()
            }
            // The same limits apply whether or not the address has an account, so a 429 reveals nothing.
            const policy = throttleRulesFor(path)
            if (policy) {
              for (const rule of policy.rules) {
                const key = emailThrottleKey(email, policy.action + '-' + rule.name, config.secret)
                if (key !== null && !(await consume(pool, key, rule.max, rule.windowSec))) {
                  throw tooMany()
                }
              }
            }
            if (path === VERIFY_PATH) {
              const key = emailThrottleKey(email, 'otp-verify-' + FAILED_VERIFY.name, config.secret)
              if (key !== null && (await peek(pool, key, FAILED_VERIFY.windowSec)) >= FAILED_VERIFY.max) {
                throw tooMany()
              }
            }
            if (email === '') {
              return
            }

            const found = await ctx.context.internalAdapter.findUserByEmail(email)
            if (path === '/sign-up/email' && found) {
              throw new APIError('UNPROCESSABLE_ENTITY', {
                code: 'USER_ALREADY_EXISTS',
                message: 'An account with this email already exists.',
              })
            }
            // Codes only ever confirm unverified accounts; they must never act as a passwordless login.
            if (found?.user.emailVerified === true && path === SEND_OTP_PATH) {
              return ctx.json({ success: true })
            }
            if (found?.user.emailVerified === true && path === VERIFY_PATH) {
              throw new APIError('BAD_REQUEST', { message: 'Invalid OTP', code: 'INVALID_OTP' })
            }
          }),
        },
      ],
      after: [
        {
          matcher: (ctx: { path?: string }) => ctx.path === VERIFY_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            if (!isAPIError(ctx.context.returned) || typeof ctx.body?.email !== 'string') {
              return
            }
            const key = emailThrottleKey(ctx.body.email, 'otp-verify-' + FAILED_VERIFY.name, config.secret)
            if (key !== null) {
              await consume(pool, key, FAILED_VERIFY.max, FAILED_VERIFY.windowSec)
            }
          }),
        },
      ],
    },
  }
}

export function createAuth(
  config: AuthConfig,
  deps: { sendMail?: SendMail; waitUntil?: (promise: Promise<unknown>) => void; now?: () => Date } = {},
) {
  const pool = new Pool({ connectionString: config.databaseUrl, max: 5, idleTimeoutMillis: 10000, connectionTimeoutMillis: 5000 })
  // Never log the error object itself: it can carry the connection string.
  pool.on('error', (error) => console.error('auth db pool error', error.message))

  let transport = deps.sendMail
  if (!transport) {
    transport = makeSendMail(config.mail)
  }
  const deliver = transport
  let now = () => new Date()
  if (deps.now) {
    now = deps.now
  }
  const dayKey = () => 'mail:daily:' + now().toISOString().slice(0, 10)
  const cap = config.mailDailyCap ?? MAIL_DAILY_CAP

  // Every email goes through the daily cap. Over it, the email is skipped and logged (no address).
  const send: SendMail = async (to, email) => {
    if (!(await consume(pool, dayKey(), cap, DAY_SEC))) {
      console.error('auth mail daily cap reached, email not sent')
      return
    }
    await deliver(to, email)
  }

  const plugins = []
  if (config.captcha.enabled && config.captcha.secretKey) {
    plugins.push(
      captcha({
        provider: 'cloudflare-turnstile',
        secretKey: config.captcha.secretKey,
        endpoints: ['/sign-up/email'],
        allowedHostnames: [new URL(config.baseUrl).hostname],
      }),
    )
  }
  plugins.push(guardPlugin({ pool, config, dayKey }))
  plugins.push(
    emailOTP({
      overrideDefaultEmailVerification: true,
      // Codes only confirm emails; they cannot create accounts or sign anyone in by themselves
      disableSignUp: true,
      otpLength: 6,
      expiresIn: 10 * 60,
      allowedAttempts: 5,
      // Encrypted, not hashed: a 6 digit code hashed is guessed in an instant by anyone who reads the table.
      storeOTP: 'encrypted',
      sendVerificationOTP: async ({ email, otp, type }) => {
        if (type === 'email-verification') {
          await send(email, buildVerificationEmail(otp))
        }
      },
    }),
  )

  const socialProviders: { google?: { clientId: string; clientSecret: string; prompt: 'select_account' } } = {}
  if (config.google.enabled && config.google.clientId && config.google.clientSecret) {
    socialProviders.google = {
      clientId: config.google.clientId,
      clientSecret: config.google.clientSecret,
      prompt: 'select_account',
    }
  }

  const advanced: {
    useSecureCookies: boolean
    ipAddress: { ipAddressHeaders: string[] }
    backgroundTasks?: { handler: (promise: Promise<unknown>) => void }
  } = {
    useSecureCookies: config.baseUrl.startsWith('https://'),
    // Vercel sets these two itself, replacing any client value
    ipAddress: { ipAddressHeaders: ['x-real-ip', 'x-forwarded-for'] },
  }
  if (deps.waitUntil) {
    // Mail goes out after the response without being dropped when the instance freezes
    advanced.backgroundTasks = { handler: deps.waitUntil }
  }

  return betterAuth({
    database: pool,
    baseURL: config.baseUrl,
    secret: config.secret,
    trustedOrigins: [config.baseUrl],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      sendResetPassword: async ({ user, url }) => {
        await send(user.email, buildPasswordResetEmail(user.name, url))
      },
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      requireEmailVerification: true,
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
    },
    // Reset tokens and code identifiers are stored hashed; only the person with the link can use it.
    verification: { storeIdentifier: 'hashed' },
    socialProviders,
    account: { accountLinking: { enabled: true, trustedProviders: ['google'] } },
    // Counts live in the database so they hold across Vercel's separate instances.
    // Sign-in and sign-up keep Better Auth's stricter built-in limit (3 per 10 seconds).
    rateLimit: { enabled: true, storage: 'database', window: 60, max: 100 },
    advanced,
    plugins,
    disabledPaths: DISABLED_AUTH_PATHS,
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            checkName(user.name)
            // No profile pictures are stored
            return { data: { ...user, image: null } }
          },
        },
        update: {
          before: async (user) => {
            if (user.name !== undefined) {
              checkName(user.name)
            }
            return { data: { ...user, image: null } }
          },
        },
      },
      account: {
        create: { before: async (account) => withoutTokens(account) },
        update: { before: async (account) => withoutTokens(account) },
      },
    },
  })
}

type Auth = ReturnType<typeof createAuth>

// Kept on globalThis so the dev server, which reloads this module, does not open a new pool each time.
const holder = globalThis as { __cadAuth?: Auth }

export function getAuth() {
  if (holder.__cadAuth) {
    return holder.__cadAuth
  }
  const result = readAuthEnv(process.env, isProductionRuntime(process.env))
  if (!result.ok) {
    throw new Error('Auth is misconfigured: ' + result.errors.join('; '))
  }
  for (const warning of result.warnings) {
    console.warn(warning)
  }
  const deps: { waitUntil?: (promise: Promise<unknown>) => void } = {}
  if (process.env.VERCEL) {
    deps.waitUntil = waitUntil
  }
  holder.__cadAuth = createAuth(result.config, deps)
  return holder.__cadAuth
}
