import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { captcha, emailOTP } from 'better-auth/plugins'
import { Pool } from 'pg'
import { readAuthEnv, type AuthConfig } from './authEnv.js'
import { buildPasswordResetEmail, buildVerificationEmail } from './mailer.js'
import { makeSendMail, type SendMail } from './sendMail.js'

// Names are only ever shown as text, but there is no reason to accept huge ones
function checkName(name: unknown) {
  if (typeof name !== 'string' || name.trim() === '' || name.length > 100) {
    throw new APIError('BAD_REQUEST', { message: 'Name must be 1 to 100 characters' })
  }
}

// Sign-up checks: mail must be configured, and an email that already has an account is said so plainly.
// It is a plugin placed after the captcha plugin because Better Auth runs options.hooks.before first
// and plugin hooks in array order; this way bots cannot use it to test which emails are registered.
function existingEmailPlugin(mailMode: AuthConfig['mail']['mode']) {
  return {
    id: 'existing-email',
    hooks: {
      before: [
        {
          matcher: (ctx: { path?: string }) => ctx.path === '/sign-up/email',
          handler: createAuthMiddleware(async (ctx) => {
            // Better Auth sends the code in the background and swallows errors, so without a mailer
            // fail here, before an account that can never be confirmed is created.
            if (mailMode === 'none') {
              throw new APIError('INTERNAL_SERVER_ERROR', { message: 'Email is not configured' })
            }
            let email = ''
            if (typeof ctx.body?.email === 'string') {
              email = ctx.body.email.trim().toLowerCase()
            }
            if (email === '') {
              return
            }
            const existing = await ctx.context.internalAdapter.findUserByEmail(email)
            if (existing) {
              throw new APIError('UNPROCESSABLE_ENTITY', {
                code: 'USER_ALREADY_EXISTS',
                message: 'An account with this email already exists.',
              })
            }
          }),
        },
      ],
    },
  }
}

export function createAuth(config: AuthConfig, deps: { sendMail?: SendMail } = {}) {
  let sendMail = deps.sendMail
  if (!sendMail) {
    sendMail = makeSendMail(config.mail)
  }
  const send = sendMail

  const plugins = []
  if (config.captcha.enabled && config.captcha.secretKey) {
    plugins.push(
      captcha({
        provider: 'cloudflare-turnstile',
        secretKey: config.captcha.secretKey,
        endpoints: ['/sign-up/email'],
      }),
    )
  }
  plugins.push(existingEmailPlugin(config.mail.mode))
  plugins.push(
    emailOTP({
      overrideDefaultEmailVerification: true,
      // Codes only confirm emails; they cannot create accounts or sign anyone in by themselves
      disableSignUp: true,
      otpLength: 6,
      expiresIn: 10 * 60,
      allowedAttempts: 5,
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

  return betterAuth({
    database: new Pool({ connectionString: config.databaseUrl, max: 5 }),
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
    socialProviders,
    account: { accountLinking: { enabled: true, trustedProviders: ['google'] } },
    // Counts live in the database so they hold across Vercel's separate instances.
    // Sign-in and sign-up keep Better Auth's stricter built-in limit (3 per 10 seconds).
    rateLimit: { enabled: true, storage: 'database', window: 60, max: 100 },
    advanced: {
      useSecureCookies: config.baseUrl.startsWith('https://'),
      // Vercel sets these two itself, replacing any client value
      ipAddress: { ipAddressHeaders: ['x-real-ip', 'x-forwarded-for'] },
    },
    plugins,
    // The email code plugin also offers code sign-in, password reset and email change; none are used here.
    disabledPaths: [
      '/sign-in/email-otp',
      '/email-otp/check-verification-otp',
      '/email-otp/request-password-reset',
      '/forget-password/email-otp',
      '/email-otp/reset-password',
      '/email-otp/request-email-change',
      '/email-otp/change-email',
    ],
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
    },
  })
}

let auth: ReturnType<typeof createAuth> | null = null

export function getAuth() {
  if (auth) {
    return auth
  }
  const isProduction = process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production'
  const result = readAuthEnv(process.env, isProduction)
  if (!result.ok) {
    throw new Error('Auth is misconfigured: ' + result.errors.join('; '))
  }
  for (const warning of result.warnings) {
    console.warn(warning)
  }
  auth = createAuth(result.config)
  return auth
}
