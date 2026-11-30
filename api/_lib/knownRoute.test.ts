import { describe, expect, it } from 'vitest'
import { guardRequest } from './authRequest'
import { DISABLED_AUTH_PATHS, matchesKnownAuthRoute, REQUIRED_AUTH_PATHS } from './disabledPaths'

describe('matchesKnownAuthRoute', () => {
  it.each(REQUIRED_AUTH_PATHS.filter((p) => !p.includes(':')))('knows the exact path %s', (p) => {
    expect(matchesKnownAuthRoute(p)).toBe(true)
  })
  it.each(['/callback/google', '/reset-password/abcdefgh', '/reset-password/' + 'A1_-'.repeat(32)])('knows %s', (p) => {
    expect(matchesKnownAuthRoute(p)).toBe(true)
  })
  it.each([
    '/callback/github',
    '/callback/Google',
    '/callback/',
    '/callback',
    '/callback/google/x',
    '/callback/:id',
    '/reset-password/abcdefg',
    '/reset-password/' + 'a'.repeat(129),
    '/reset-password/abc.defgh',
    '/reset-password/abc%2Fdefgh',
    '/reset-password/abcdefgh/x',
    '/reset-password/:token',
    '/sign-in/email/',
    '/sign-in',
    'sign-in/email',
    '/api/auth/sign-in/email',
    '',
    '/Sign-In/email',
  ])('does not know %j', (p) => {
    expect(matchesKnownAuthRoute(p)).toBe(false)
  })
  it.each(DISABLED_AUTH_PATHS)('does not know the disabled path %s', (p) => {
    expect(matchesKnownAuthRoute(p)).toBe(false)
  })
  it('never throws on non-strings', () => {
    for (const v of [undefined, null, 5, {}]) {
      expect(matchesKnownAuthRoute(v as unknown as string)).toBe(false)
    }
  })
})

describe('guardRequest only lets known routes through', () => {
  const post = (p: string) => new Request('https://x.test' + p, { method: 'POST', body: '{}' })
  it.each(['/api/auth/callback/github', '/api/auth/list-sessions', '/api/auth/delete-user/callback', '/api/auth/reset-password/short'])(
    'refuses %s with a 400',
    async (p) => {
      const out = await guardRequest(post(p))
      expect(out).toBeInstanceOf(Response)
      expect((out as Response).status).toBe(400)
    },
  )
  it.each(['/api/auth/callback/google', '/api/auth/reset-password/abcdefgh', '/api/auth/sign-in/email'])('lets %s through', async (p) => {
    expect(await guardRequest(post(p))).toBeInstanceOf(Request)
  })
  it('works for the rewritten shape too', async () => {
    expect(await guardRequest(post('/api/auth?__p=callback%2Fgoogle'))).toBeInstanceOf(Request)
    expect(await guardRequest(post('/api/auth?__p=callback%2Fgithub'))).toBeInstanceOf(Response)
  })
})
