import { describe, expect, it, vi } from 'vitest'
import { widgetHandlers } from './turnstile'

function setup() {
  const onToken = vi.fn()
  const setProblem = vi.fn()
  return { onToken, setProblem, h: widgetHandlers(onToken, setProblem) }
}

describe('widgetHandlers', () => {
  it('passes a new token on and clears an old problem message', () => {
    const { h, onToken, setProblem } = setup()
    h.callback('tok-1')
    expect(onToken).toHaveBeenCalledWith('tok-1')
    expect(setProblem).toHaveBeenCalledWith(null)
  })
  it('on expiry drops the token and says the check expired', () => {
    const { h, onToken, setProblem } = setup()
    h.expired()
    expect(onToken).toHaveBeenCalledWith(null)
    expect(setProblem).toHaveBeenCalledWith(expect.stringMatching(/expired/i))
  })
  it('on error drops the token and says the check could not run', () => {
    const { h, onToken, setProblem } = setup()
    h.error()
    expect(onToken).toHaveBeenCalledWith(null)
    expect(setProblem).toHaveBeenCalledWith(expect.stringMatching(/could not run|retry/i))
  })
  it('a problem followed by a good token ends with the problem cleared', () => {
    const { h, setProblem } = setup()
    h.error()
    h.callback('tok-2')
    expect(setProblem.mock.calls.at(-1)).toEqual([null])
  })
})
