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
