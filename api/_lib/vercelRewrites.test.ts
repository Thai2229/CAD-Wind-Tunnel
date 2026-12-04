import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('vercel.json', () => {
  const config = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')) as {
    rewrites: { source: string; destination: string }[]
  }
  it('keeps the auth rewrite', () => {
    expect(config.rewrites).toContainEqual({ source: '/api/auth/:path*', destination: '/api/auth?__p=:path*' })
  })
  it('rewrites /api/models/* to the one models function', () => {
    expect(config.rewrites).toContainEqual({ source: '/api/models/:path*', destination: '/api/models?__p=:path*' })
  })
})
