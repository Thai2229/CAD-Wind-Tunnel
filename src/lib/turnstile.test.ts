import { describe, expect, it, vi } from 'vitest'
import { TURNSTILE_SCRIPT, createTurnstileLoader, type TurnstileApi } from './turnstile'

const api: TurnstileApi = { render: () => 'id', reset: () => {}, remove: () => {} }

function setup() {
  let current: TurnstileApi | undefined
  const scripts: { onLoad: () => void; onError: () => void }[] = []
  const addScript = vi.fn((_src: string, onLoad: () => void, onError: () => void) => {
    scripts.push({ onLoad, onError })
  })
  const load = createTurnstileLoader({ getApi: () => current, addScript })
  return { load, scripts, addScript, setApi: (a: TurnstileApi | undefined) => (current = a) }
}

describe('createTurnstileLoader', () => {
  it('adds the script once for concurrent callers and resolves them with the API', async () => {
    const s = setup()
    const a = s.load()
    const b = s.load()
    expect(s.addScript).toHaveBeenCalledTimes(1)
    expect(s.addScript.mock.calls[0]![0]).toBe(TURNSTILE_SCRIPT)
    s.setApi(api)
    s.scripts[0]!.onLoad()
    expect(await a).toBe(api)
    expect(await b).toBe(api)
  })
  it('does not add a script when the API is already present', async () => {
    const s = setup()
    s.setApi(api)
    expect(await s.load()).toBe(api)
    expect(s.addScript).not.toHaveBeenCalled()
  })
  it('rejects when the script fails and tries again on the next call', async () => {
    const s = setup()
    const first = s.load()
    s.scripts[0]!.onError()
    await expect(first).rejects.toThrow(/failed to load/i)
    await Promise.resolve()
    const second = s.load()
    expect(s.addScript).toHaveBeenCalledTimes(2)
    s.setApi(api)
    s.scripts[1]!.onLoad()
    expect(await second).toBe(api)
  })
  it('rejects when the script loads but the API is missing', async () => {
    const s = setup()
    const p = s.load()
    s.scripts[0]!.onLoad()
    await expect(p).rejects.toThrow(/without its API/i)
  })
  it('only loads the Cloudflare Turnstile script', () => {
    expect(TURNSTILE_SCRIPT).toBe('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit')
  })
})
