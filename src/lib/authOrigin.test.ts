import { describe, expect, it } from 'vitest'
import { authOrigin } from './authOrigin'

describe('authOrigin', () => {
  it('strips the path from a Neon Auth URL', () => {
    expect(authOrigin('https://ep-x.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth')).toBe(
      'https://ep-x.neonauth.c-9.us-east-2.aws.neon.tech',
    )
  })
  it('lower-cases scheme and host, keeps a non-default port, strips query and hash', () => {
    expect(authOrigin('HTTPS://Example.COM:8443/a?b#c')).toBe('https://example.com:8443')
  })
  it('drops the default port', () => {
    expect(authOrigin('https://example.com:443/')).toBe('https://example.com')
  })
  it('trims surrounding whitespace', () => {
    expect(authOrigin('  https://example.com/x  ')).toBe('https://example.com')
  })
  it.each([undefined, null, '', '   ', 'garbage', 'example.com', '//example.com', 'https://'])(
    'returns null for %j',
    (v) => {
      expect(authOrigin(v as string | undefined | null)).toBeNull()
    },
  )
  it.each([
    'http://example.com',
    'javascript:alert(1)',
    'data:text/html,hi',
    'ftp://example.com',
    'wss://example.com',
  ])('returns null for disallowed scheme %s', (v) => {
    expect(authOrigin(v)).toBeNull()
  })
  it.each([
    'https://user:pass@example.com/x',
    'https://user@example.com',
    'https://:pass@example.com',
  ])('returns null for credentials in %s', (v) => {
    expect(authOrigin(v)).toBeNull()
  })
})

describe('authOrigin host filtering (CSP injection)', () => {
  it.each([
    'https://a.com;script-src',
    'https://a.com%3Bx',
    'https://a.com,b.com',
    'https://a.com%2Cb.com',
    'https://*.evil.com/x',
    'https://a.com%27x',
    'https://a.com%60x',
    'https://a.com%5Cx',
    'https://a.com%C2%A0x',
    'https://a.com%20x',
    'https://a.com%0Ax',
  ])('returns null for hostile host %s', (v) => {
    expect(authOrigin(v)).toBeNull()
  })

  it.each(['https://...', 'https://---', 'https://.', 'https://-', 'https://-a.com', 'https://a-.com', 'https://a..com'])(
    'returns null for malformed host %s',
    (v) => {
      expect(authOrigin(v)).toBeNull()
    },
  )

  it('returns null for IPv6 literals', () => {
    expect(authOrigin('https://[::1]/')).toBeNull()
    expect(authOrigin('https://[2001:db8::1]:8443/x')).toBeNull()
  })

  it('only looks at the host, so a path with ; or , is fine', () => {
    expect(authOrigin('https://a.com/x;y')).toBe('https://a.com')
    expect(authOrigin('https://a.com/x,y?z=*#\'')).toBe('https://a.com')
  })

  it('lower-cases an uppercase host', () => {
    expect(authOrigin('https://EXAMPLE.com')).toBe('https://example.com')
  })

  it('returns the punycode origin for an internationalised host', () => {
    expect(authOrigin('https://bücher.example/')).toBe('https://xn--bcher-kva.example')
  })

  it('accepts single-label and hyphenated hosts', () => {
    expect(authOrigin('https://localhost')).toBe('https://localhost')
    expect(authOrigin('https://ep-x-1.neon.tech:8443/a')).toBe('https://ep-x-1.neon.tech:8443')
  })

  it('never returns a string containing ; , * quote space or newline for 30 hostile inputs', () => {
    const hostile = [
      'https://a.com;script-src',
      'https://a.com;',
      'https://a.com%3Bx',
      'https://a.com%3bscript-src%20*',
      'https://a.com,b.com',
      'https://a.com%2Cb.com',
      'https://*.evil.com/x',
      'https://*',
      'https://a.com%2A',
      "https://a.com'",
      'https://a.com%27x',
      'https://a.com%22x',
      'https://a.com%60x',
      'https://a.com%5Cx',
      'https://a.com%20x',
      'https://a.com%09x',
      'https://a.com%0Ax',
      'https://a.com%0Dx',
      'https://a.com%C2%A0x',
      'https://a.com%E2%80%A8x',
      'https://a.com x',
      'https://a.com\nscript-src',
      'https://a.com\r\nx',
      'https://a.com/;',
      'https://[::1]/',
      'https://...',
      'https://---',
      "https://a.com'; script-src 'unsafe-inline'",
      'https://a.com; connect-src *',
      'https://a.com,*',
    ]
    expect(hostile).toHaveLength(30)
    for (const v of hostile) {
      const out = authOrigin(v)
      if (out !== null) expect(out).not.toMatch(/[;,*'\s`\\]/)
    }
  })
})

