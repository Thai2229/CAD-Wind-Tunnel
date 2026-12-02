import { describe, expect, it } from 'vitest'
import { restoreAuthUrl } from './restoreAuthUrl'

const O = 'https://x.test'
const r = (path: string) => restoreAuthUrl(O + path)

describe('restoreAuthUrl, already-original URLs', () => {
  it.each([
    '/api/auth/sign-in/email',
    '/api/auth/callback/google?code=1&state=2',
    '/api/auth/get-session',
    '/api/auth/email-otp/verify-email?a=b&a=c',
  ])('returns %s unchanged', (p) => {
    expect(r(p)).toBe(O + p)
  })

  it('does not treat __p specially once the path is already original', () => {
    expect(r('/api/auth/sign-in/email?__p=other')).toBe(O + '/api/auth/sign-in/email?__p=other')
  })
})

describe('restoreAuthUrl, rebuilding from __p', () => {
  it('rebuilds the path and removes __p, keeping other parameters in order and encoding', () => {
    expect(restoreAuthUrl('https://x.test/api/auth?__p=sign-in%2Femail&a=1')).toBe('https://x.test/api/auth/sign-in/email?a=1')
  })
  it('works for the trailing-slash base path', () => {
    expect(r('/api/auth/?__p=get-session')).toBe(O + '/api/auth/get-session')
  })
  it('keeps a user callbackURL exactly as encoded', () => {
    const cb = 'callbackURL=https%3A%2F%2Fx.test%2Fdone%3Fa%3D1%26b%3D2'
    expect(r(`/api/auth?${cb}&__p=sign-in%2Fsocial`)).toBe(`${O}/api/auth/sign-in/social?${cb}`)
  })
  it('keeps the order when __p is in the middle or last', () => {
    expect(r('/api/auth?a=1&__p=x&b=2')).toBe(O + '/api/auth/x?a=1&b=2')
    expect(r('/api/auth?a=1&b=2&__p=x')).toBe(O + '/api/auth/x?a=1&b=2')
  })
  it('keeps repeated keys and plus signs and empty values as they were', () => {
    expect(r('/api/auth?k=1&__p=x&k=2&q=a+b&e=')).toBe(O + '/api/auth/x?k=1&k=2&q=a+b&e=')
  })
  it('has no question mark when nothing else is left', () => {
    expect(r('/api/auth?__p=get-session')).toBe(O + '/api/auth/get-session')
  })
  it('drops a hash fragment', () => {
    expect(r('/api/auth?__p=get-session&a=1#frag')).toBe(O + '/api/auth/get-session?a=1')
  })
  it('keeps the origin, including a port and http', () => {
    expect(restoreAuthUrl('http://localhost:5173/api/auth?__p=x')).toBe('http://localhost:5173/api/auth/x')
  })
  it('does not touch a user parameter named path', () => {
    expect(r('/api/auth?__p=x&path=..%2Fetc')).toBe(O + '/api/auth/x?path=..%2Fetc')
  })
  it('does not treat a parameter named _p or p as the path', () => {
    expect(r('/api/auth?p=x&_p=y')).toBe(O + '/api/auth?p=x&_p=y')
  })
})

describe('restoreAuthUrl, multi-segment and normalisation', () => {
  it.each([
    ['callback%2Fgoogle', '/api/auth/callback/google'],
    ['email-otp%2Fverify-email', '/api/auth/email-otp/verify-email'],
    ['callback/google', '/api/auth/callback/google'],
    ['%2Fsign-in%2Femail', '/api/auth/sign-in/email'],
    ['/sign-in/email', '/api/auth/sign-in/email'],
    ['%2fsign-in%2femail', '/api/auth/sign-in/email'],
  ])('__p=%s gives %s', (p, expected) => {
    expect(r(`/api/auth?__p=${p}`)).toBe(O + expected)
  })
  it('a leading slash and none are the same', () => {
    expect(r('/api/auth?__p=%2Fa')).toBe(r('/api/auth?__p=a'))
  })
  it('accepts a path of exactly 200 characters and rejects 201', () => {
    const p200 = 'a'.repeat(200)
    expect(r(`/api/auth?__p=${p200}`)).toBe(`${O}/api/auth/${p200}`)
    expect(r(`/api/auth?__p=${'a'.repeat(201)}`)).toBeNull()
  })
})

describe('restoreAuthUrl, bare base path', () => {
  it('returns /api/auth with its query unchanged when there is no __p', () => {
    expect(r('/api/auth')).toBe(O + '/api/auth')
    expect(r('/api/auth?a=1&b=%2F')).toBe(O + '/api/auth?a=1&b=%2F')
  })
})

describe('restoreAuthUrl, rejected input', () => {
  it.each([
    ['dot-dot segment', '..'],
    ['dot segment', '.'],
    ['nested dot-dot', 'a%2F..%2Fb'],
    ['leading dot-dot', '..%2Fa'],
    ['trailing dot', 'a%2F.'],
    ['backslash', 'a%5Cb'],
    ['NUL', 'a%00b'],
    ['newline', 'a%0Ab'],
    ['carriage return', 'a%0Db'],
    ['tab', 'a%09b'],
    ['DEL', 'a%7Fb'],
    ['empty segment', 'a%2F%2Fb'],
    ['empty segment (raw)', 'a//b'],
    ['percent-encoded dot segment', '%252e%252e'],
    ['mixed-case encoded dots', '%2E%2E'],
    ['encoded dot', '%2e'],
    ['double-encoded mixed case', '%252E%252E'],
    ['double-encoded slash path', 'a%252F..%252Fb'],
  ])('returns null for %s', (_name, p) => {
    expect(r(`/api/auth?__p=${p}`)).toBeNull()
  })

  it('returns null when __p appears more than once', () => {
    expect(r('/api/auth?__p=a&__p=b')).toBeNull()
    expect(r('/api/auth?__p=a&x=1&__p=a')).toBeNull()
  })
  it('returns null for a trailing slash in the decoded path, which is an empty segment', () => {
    expect(r('/api/auth?__p=a%2F')).toBeNull()
  })
  it('returns null for an empty __p', () => {
    expect(r('/api/auth?__p=')).toBeNull()
    expect(r('/api/auth?__p=%2F')).toBeNull()
  })
  it.each(['/api/other', '/api/other?__p=x', '/api/authx', '/api/authx/y', '/api', '/', '/api/auth-other?__p=x', '/x/api/auth/y', '/API/AUTH/x'])(
    'returns null for a different path %s',
    (p) => {
      expect(r(p)).toBeNull()
    },
  )
  it('never throws on garbage input', () => {
    for (const bad of ['', 'garbage', '/', 'http://', '//', ':::']) {
      expect(() => restoreAuthUrl(bad)).not.toThrow()
    }
  })
})

describe('restoreAuthUrl, unicode and hostile text', () => {
  it('keeps a unicode slash lookalike as literal text, not a separator', () => {
    const out = r('/api/auth?__p=a%E2%88%95b')
    expect(out).not.toBeNull()
    const segs = new URL(out!).pathname.split('/')
    expect(segs).toHaveLength(4)
    expect(segs.slice(0, 3)).toEqual(['', 'api', 'auth'])
  })
  it('a fullwidth dot pair is plain text, not a dot segment', () => {
    const out = r('/api/auth?__p=%EF%BC%8E%EF%BC%8E')
    if (out !== null) {
      expect(new URL(out).pathname.split('/')).toHaveLength(4)
    }
  })
  it('never decodes twice: the result never contains a real dot segment or a decoded slash from a doubly-encoded input', () => {
    for (const p of ['%252e%252e', '%252E%252E', 'a%252Fb', '%252e', 'a%252F..%252Fb']) {
      const out = r(`/api/auth?__p=${p}`)
      if (out !== null) {
        const segs = new URL(out).pathname.split('/')
        expect(segs).not.toContain('..')
        expect(segs).not.toContain('.')
        expect(segs.length).toBe(4)
      }
    }
  })
})

describe('restoreAuthUrl, invariants', () => {
  const inputs = [
    '/api/auth?__p=sign-in%2Femail&a=1',
    '/api/auth?a=1&__p=callback%2Fgoogle&a=2#h',
    '/api/auth/sign-in/email?x=1',
    '/api/auth',
    '/api/auth/?__p=get-session',
  ]
  it.each(inputs)('is idempotent for %s', (p) => {
    const once = r(p)
    expect(once).not.toBeNull()
    expect(restoreAuthUrl(once!)).toBe(once)
  })
  it.each(inputs)('keeps the input origin for %s', (p) => {
    expect(r(p)!.startsWith(O + '/')).toBe(true)
    expect(new URL(r(p)!).origin).toBe(O)
  })
  it('never leaves __p in the output', () => {
    for (const p of inputs.slice(0, 2)) {
      expect(r(p)!).not.toContain('__p')
    }
  })
})
