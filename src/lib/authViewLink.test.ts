import { describe, expect, it } from 'vitest'
import { INVALID_LINK_NOTICE, readResetNotice, searchWithoutResetParams, takeResetParams } from './authView'

const TOKEN = 'abcd1234EFGH_-56'

describe('readResetNotice', () => {
  it.each(['INVALID_TOKEN', 'TOKEN_EXPIRED'])('gives the notice for view=reset and error=%s without a token', (code) => {
    expect(readResetNotice(`?view=reset&error=${code}`)).toBe(INVALID_LINK_NOTICE)
    expect(readResetNotice(`error=${code}&view=reset`)).toBe(INVALID_LINK_NOTICE)
  })
  it('says the link is invalid or expired and asks for a new one', () => {
    expect(INVALID_LINK_NOTICE).toBe('This reset link is invalid or has expired. Request a new one.')
  })
  it.each([
    '',
    '?view=reset',
    '?error=INVALID_TOKEN',
    '?view=signin&error=INVALID_TOKEN',
    '?view=reset&error=SOMETHING_ELSE',
    '?view=reset&error=invalid_token',
    `?view=reset&error=INVALID_TOKEN&token=${TOKEN}`,
    '?view=reset&error=INVALID_TOKEN&error=TOKEN_EXPIRED',
  ])('returns null for %j', (s) => {
    expect(readResetNotice(s)).toBeNull()
  })
  it('never throws on non-strings', () => {
    for (const v of [undefined, null, 5, {}]) expect(readResetNotice(v as unknown as string)).toBeNull()
  })
})

describe('searchWithoutResetParams', () => {
  it('removes view, token and error and keeps everything else in order', () => {
    expect(searchWithoutResetParams(`?a=1&view=reset&token=${TOKEN}&error=X&b=2`)).toBe('?a=1&b=2')
  })
  it('returns an empty string when nothing is left', () => {
    expect(searchWithoutResetParams(`?view=reset&token=${TOKEN}`)).toBe('')
    expect(searchWithoutResetParams('?view=reset&error=INVALID_TOKEN')).toBe('')
    expect(searchWithoutResetParams('')).toBe('')
  })
  it('leaves unrelated queries alone and accepts a missing question mark', () => {
    expect(searchWithoutResetParams('?utm=x')).toBe('?utm=x')
    expect(searchWithoutResetParams(`view=reset&token=${TOKEN}&utm=x`)).toBe('?utm=x')
  })
  it('removes repeated params', () => {
    expect(searchWithoutResetParams('?token=aaaaaaaa&token=bbbbbbbb&view=reset')).toBe('')
  })
  it('never throws and returns a string for non-strings', () => {
    for (const v of [undefined, null, 5, {}]) expect(searchWithoutResetParams(v as unknown as string)).toBe('')
  })
})

describe('takeResetParams', () => {
  it('returns the token and the cleaned search for a valid reset link', () => {
    expect(takeResetParams(`?view=reset&token=${TOKEN}&utm=x`)).toEqual({
      token: TOKEN,
      notice: null,
      fromLink: true,
      cleaned: '?utm=x',
    })
  })
  it('returns the invalid-link notice and no token for an error link', () => {
    expect(takeResetParams('?view=reset&error=INVALID_TOKEN')).toEqual({
      token: null,
      notice: INVALID_LINK_NOTICE,
      fromLink: true,
      cleaned: '',
    })
  })
  it('treats a bare view=reset as a link that has no usable token and starts on the forgot screen', () => {
    expect(takeResetParams('?view=reset')).toEqual({ token: null, notice: null, fromLink: true, cleaned: '' })
    expect(takeResetParams('?view=reset&token=short')).toEqual({ token: null, notice: null, fromLink: true, cleaned: '' })
  })
  it('does nothing for ordinary pages and keeps their query', () => {
    expect(takeResetParams('')).toEqual({ token: null, notice: null, fromLink: false, cleaned: '' })
    expect(takeResetParams('?utm=x')).toEqual({ token: null, notice: null, fromLink: false, cleaned: '?utm=x' })
  })
  it('is idempotent on its own cleaned output', () => {
    const first = takeResetParams(`?view=reset&token=${TOKEN}`)
    const second = takeResetParams(first.cleaned)
    expect(second.token).toBeNull()
    expect(second.fromLink).toBe(false)
    expect(second.cleaned).toBe(first.cleaned)
  })
  it('never throws on non-strings', () => {
    for (const v of [undefined, null, 5, {}]) {
      expect(takeResetParams(v as unknown as string)).toEqual({ token: null, notice: null, fromLink: false, cleaned: '' })
    }
  })
})
