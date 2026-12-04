import { describe, expect, it } from 'vitest'
import { MODEL_BUCKET_ORIGINS, buildPageCsp } from './pageCsp'

const CF = 'https://challenges.cloudflare.com'
const BUCKETS = ['https://cad-wind-tunnel-prod.s3.us-east-2.amazonaws.com', 'https://cad-wind-tunnel-staging.s3.us-east-2.amazonaws.com']

function parse(csp: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const part of csp.split(';')) {
    const tokens = part.trim().split(/\s+/).filter((t) => t !== '')
    if (tokens.length === 0) continue
    out.set(tokens[0]!, tokens.slice(1))
  }
  return out
}

describe('MODEL_BUCKET_ORIGINS', () => {
  it('is exactly the two bucket origins', () => {
    expect([...MODEL_BUCKET_ORIGINS]).toEqual(BUCKETS)
  })
})

describe('buildPageCsp', () => {
  it('has exactly the expected directives and sources', () => {
    const csp = buildPageCsp()
    const d = parse(csp)
    expect(Object.fromEntries(d)).toEqual({
      'default-src': ["'self'"],
      'script-src': ["'self'", CF],
      'frame-src': [CF],
      'img-src': ["'self'", 'data:', 'blob:'],
      'style-src': ["'self'", "'unsafe-inline'"],
      'connect-src': ["'self'", 'data:', 'blob:', ...BUCKETS],
      'worker-src': ["'self'", 'blob:'],
      'base-uri': ["'none'"],
      'form-action': ["'none'"],
      'object-src': ["'none'"],
    })
  })
  it('allows only self and Cloudflare for scripts, with no inline or eval', () => {
    const csp = buildPageCsp()
    const d = parse(csp)
    expect([...d.get('script-src')!].sort()).toEqual(["'self'", CF].sort())
    expect(csp).not.toContain('unsafe-eval')
    expect(d.get('script-src')).not.toContain("'unsafe-inline'")
  })
  it('allows only Cloudflare in frames', () => {
    const csp = buildPageCsp()
    const d = parse(csp)
    expect(d.get('frame-src')).toEqual([CF])
  })
  it('allows only the two exact bucket hosts as external hosts in connect-src', () => {
    const csp = buildPageCsp()
    const d = parse(csp)
    expect(d.get('connect-src')!.filter((s) => s.includes('://'))).toEqual(BUCKETS)
  })
  it('lets the buckets into connect-src only', () => {
    const d = parse(buildPageCsp())
    for (const [name, tokens] of d) {
      if (name !== 'connect-src') {
        expect(tokens.some((s) => s.includes('amazonaws'))).toBe(false)
      }
    }
  })
  it('has no wildcards, newlines or empty directives', () => {
    const csp = buildPageCsp()
    const d = parse(csp)
    expect(csp).not.toContain('*')
    expect(csp).not.toMatch(/[\r\n]/)
    expect(csp).not.toMatch(/;\s*;/)
    expect(csp.trim().endsWith(';')).toBe(false)
    for (const tokens of d.values()) {
      expect(tokens.length).toBeGreaterThan(0)
      for (const t of tokens) expect(t).not.toContain(';')
    }
  })
  it('keeps base-uri, form-action and object-src at none', () => {
    const csp = buildPageCsp()
    const d = parse(csp)
    for (const name of ['base-uri', 'form-action', 'object-src']) {
      expect(d.get(name)).toEqual(["'none'"])
    }
  })
  it('does not mention the old Neon auth host', () => {
    expect(buildPageCsp()).not.toMatch(/neon/i)
  })
})
