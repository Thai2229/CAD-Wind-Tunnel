import { describe, expect, it } from 'vitest'
import { isAllowedRequestOrigin } from './origin'

const ALLOWED = 'https://cad-wind-tunnel.vercel.app'

function headers(values: Record<string, string>) {
  const lower: Record<string, string> = {}
  for (const k of Object.keys(values)) lower[k.toLowerCase()] = values[k]!
  return {
    get(name: string): string | null {
      const v = lower[name.toLowerCase()]
      if (v === undefined) return null
      return v
    },
  }
}

const check = (method: string, h: Record<string, string>, allowed = ALLOWED) =>
  isAllowedRequestOrigin(method, headers(h), allowed)

describe('isAllowedRequestOrigin safe methods', () => {
  it.each(['GET', 'HEAD', 'OPTIONS', 'get', 'Head', 'options'])('always allows %s', (m) => {
    expect(check(m, {})).toBe(true)
    expect(check(m, { Origin: 'https://evil.com' })).toBe(true)
    expect(check(m, { Origin: 'null' })).toBe(true)
  })
})

describe('isAllowedRequestOrigin unsafe methods', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'post', 'DeLeTe', 'FOO'])('allows %s from the same origin', (m) => {
    expect(check(m, { Origin: ALLOWED })).toBe(true)
  })
  it.each(['POST', 'put', 'PATCH', 'delete'])('rejects %s from another origin', (m) => {
    expect(check(m, { Origin: 'https://evil.com' })).toBe(false)
  })
  it('compares normalised origins: host case and trailing slash do not matter', () => {
    expect(check('POST', { Origin: 'HTTPS://CAD-Wind-Tunnel.Vercel.App' })).toBe(true)
    expect(check('POST', { Origin: ALLOWED + '/' })).toBe(true)
    expect(check('POST', { Origin: ALLOWED }, ALLOWED + '/')).toBe(true)
    expect(check('POST', { Origin: ALLOWED }, 'HTTPS://CAD-WIND-TUNNEL.VERCEL.APP')).toBe(true)
  })
  it('treats the default https port as the same origin', () => {
    expect(check('POST', { Origin: 'https://cad-wind-tunnel.vercel.app:443' })).toBe(true)
  })
  it('rejects a missing Origin', () => {
    expect(check('POST', {})).toBe(false)
  })
  it("rejects the literal 'null' origin, even with Sec-Fetch-Site same-origin", () => {
    expect(check('POST', { Origin: 'null' })).toBe(false)
    expect(check('POST', { Origin: 'null', 'Sec-Fetch-Site': 'same-origin' })).toBe(false)
  })
  it('rejects a different scheme, port or host', () => {
    expect(check('POST', { Origin: 'http://cad-wind-tunnel.vercel.app' })).toBe(false)
    expect(check('POST', { Origin: 'https://cad-wind-tunnel.vercel.app:8443' })).toBe(false)
    expect(check('POST', { Origin: 'https://other.vercel.app' })).toBe(false)
    expect(check('POST', { Origin: 'https://sub.cad-wind-tunnel.vercel.app' })).toBe(false)
  })
  it('rejects look-alike prefixes and tricks', () => {
    expect(check('POST', { Origin: 'https://cad-wind-tunnel.vercel.app.evil.com' })).toBe(false)
    expect(check('POST', { Origin: 'https://cad-wind-tunnel.vercel.app@evil.com' })).toBe(false)
    expect(check('POST', { Origin: 'https://evil.com/https://cad-wind-tunnel.vercel.app' })).toBe(false)
    expect(check('POST', { Origin: 'https://cad-wind-tunnel.vercel.appx' })).toBe(false)
  })
  it('rejects garbage and empty origins', () => {
    expect(check('POST', { Origin: '' })).toBe(false)
    expect(check('POST', { Origin: 'garbage' })).toBe(false)
    expect(check('POST', { Origin: 'javascript:alert(1)' })).toBe(false)
  })
  it('accepts a missing Origin only when Sec-Fetch-Site is same-origin', () => {
    expect(check('POST', { 'Sec-Fetch-Site': 'same-origin' })).toBe(true)
    expect(check('POST', { 'Sec-Fetch-Site': 'cross-site' })).toBe(false)
    expect(check('POST', { 'Sec-Fetch-Site': 'same-site' })).toBe(false)
    expect(check('POST', { 'Sec-Fetch-Site': 'none' })).toBe(false)
  })
  it('lets a present, wrong Origin win over Sec-Fetch-Site same-origin', () => {
    expect(check('POST', { Origin: 'https://evil.com', 'Sec-Fetch-Site': 'same-origin' })).toBe(false)
  })
  it('rejects unsafe methods when the allowed origin itself is garbage', () => {
    expect(check('POST', { Origin: 'garbage' }, 'garbage')).toBe(false)
    expect(check('POST', { Origin: '' }, '')).toBe(false)
  })
  it('works for a local dev origin with a port', () => {
    expect(check('POST', { Origin: 'http://localhost:5173' }, 'http://localhost:5173')).toBe(true)
    expect(check('POST', { Origin: 'http://localhost:5174' }, 'http://localhost:5173')).toBe(false)
  })
})
