import { describe, expect, it } from 'vitest'
import { FETCH_DEFAULTS, fetchAuthConfig, parseAuthConfig } from './authConfig'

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

describe('fetchAuthConfig retry', () => {
  it('retries once after a network failure and returns the second answer', async () => {
    let calls = 0
    const flaky = async () => {
      calls += 1
      if (calls === 1) throw new TypeError('Failed to fetch')
      return new Response(JSON.stringify(ok), { headers: { 'content-type': 'application/json' } })
    }
    expect(await fetchAuthConfig(flaky, 5000, 5)).toEqual(ok)
    expect(calls).toBe(2)
  })
  it('retries once after a 5xx and gives up after the second failure', async () => {
    let calls = 0
    const down = async () => {
      calls += 1
      return new Response('x', { status: 503 })
    }
    expect(await fetchAuthConfig(down, 5000, 5)).toBeNull()
    expect(calls).toBe(2)
  })
  it('does not retry a definite no: a 404 or an HTML page', async () => {
    let calls = 0
    const html = async () => {
      calls += 1
      return new Response('<html></html>', { headers: { 'content-type': 'text/html' } })
    }
    expect(await fetchAuthConfig(html, 5000, 5)).toBeNull()
    const notFound = async () => {
      calls += 1
      return new Response('', { status: 404 })
    }
    expect(await fetchAuthConfig(notFound, 5000, 5)).toBeNull()
    expect(calls).toBe(2)
  })
  it('waits the retry delay between the two tries', async () => {
    const times: number[] = []
    const failing = async () => {
      times.push(Date.now())
      throw new TypeError('Failed to fetch')
    }
    await fetchAuthConfig(failing, 5000, 150)
    expect(times).toHaveLength(2)
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(140)
  })
  it('defaults to a 5 second timeout and a 1 second retry delay', async () => {
    let signalSeen: AbortSignal | undefined
    const ok1 = async (_i: string, init: RequestInit) => {
      signalSeen = init.signal ?? undefined
      return new Response(JSON.stringify(ok), { headers: { 'content-type': 'application/json' } })
    }
    expect(await fetchAuthConfig(ok1)).toEqual(ok)
    expect(signalSeen).toBeDefined()
    expect(FETCH_DEFAULTS).toEqual({ timeoutMs: 5000, retryDelayMs: 1000 })
  })
})
