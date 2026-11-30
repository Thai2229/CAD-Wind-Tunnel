import { describe, expect, it } from 'vitest'
import { fetchAuthConfig, parseAuthConfig } from './authConfig'

const ok = { google: true, captcha: { enabled: true, siteKey: '0x4AAAAAAAsitekey_public' } }

function reply(body: unknown, init: { status?: number; type?: string } = {}) {
  return async () =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status: init.status ?? 200,
      headers: { 'content-type': init.type ?? 'application/json' },
    })
}

describe('parseAuthConfig', () => {
  it('accepts the server shape', () => {
    expect(parseAuthConfig(ok)).toEqual(ok)
    expect(parseAuthConfig({ google: false, captcha: { enabled: false, siteKey: null } })).toEqual({
      google: false,
      captcha: { enabled: false, siteKey: null },
    })
  })
  it('drops unknown fields', () => {
    expect(parseAuthConfig({ ...ok, extra: 'x', captcha: { ...ok.captcha, secret: 's' } })).toEqual(ok)
  })
  it.each([null, undefined, 5, 'x', [], {}, { google: 'yes', captcha: {} }, { google: true }, { google: true, captcha: null }, { google: true, captcha: { enabled: 1, siteKey: null } }, { google: true, captcha: { enabled: true, siteKey: 5 } }])(
    'rejects %j',
    (v) => {
      expect(parseAuthConfig(v)).toBeNull()
    },
  )
})

describe('fetchAuthConfig', () => {
  it('returns the parsed config on a JSON 200', async () => {
    expect(await fetchAuthConfig(reply(ok))).toEqual(ok)
  })
  it('returns null on a non-ok status, a non-JSON reply or a bad shape', async () => {
    expect(await fetchAuthConfig(reply(ok, { status: 404 }))).toBeNull()
    expect(await fetchAuthConfig(reply('<html></html>', { type: 'text/html' }))).toBeNull()
    expect(await fetchAuthConfig(reply({ nope: true }))).toBeNull()
    expect(await fetchAuthConfig(reply('not json', { type: 'application/json' }))).toBeNull()
  })
  it('returns null when the request fails or is aborted', async () => {
    expect(await fetchAuthConfig(async () => Promise.reject(new TypeError('Failed to fetch')))).toBeNull()
  })
  it('gives up after the timeout', async () => {
    const hang = (_i: string, init: RequestInit) =>
      new Promise<Response>((_res, rej) => init.signal?.addEventListener('abort', () => rej(new Error('aborted'))))
    const t = Date.now()
    expect(await fetchAuthConfig(hang, 50)).toBeNull()
    expect(Date.now() - t).toBeLessThan(1500)
  })
  it('asks with no-store', async () => {
    let seen: RequestInit | undefined
    await fetchAuthConfig(async (_i, init) => {
      seen = init
      return new Response('{}', { headers: { 'content-type': 'application/json' } })
    })
    expect(seen?.cache).toBe('no-store')
  })
})
