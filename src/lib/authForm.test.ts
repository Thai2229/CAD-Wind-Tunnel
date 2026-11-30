import { describe, expect, it } from 'vitest'
import { validateSignIn, validateSignUp, type SignInInput, type SignUpInput } from './authForm'

const good: SignUpInput = { name: 'Ada', email: 'ada@example.com', password: 'longenough' }

function errorsOf(r: { ok: boolean; errors?: object }) {
  expect(r.ok).toBe(false)
  return (r.errors ?? {}) as { name?: string; email?: string; password?: string }
}

describe('validateSignUp', () => {
  it('normalises valid input', () => {
    const r = validateSignUp({ name: '  Ada L  ', email: ' Foo@Example.COM ', password: '  pass word  ' })
    expect(r).toEqual({ ok: true, value: { name: 'Ada L', email: 'foo@example.com', password: '  pass word  ' } })
  })

  it('accepts a unicode name', () => {
    const r = validateSignUp({ ...good, name: 'Zoë 田中' })
    expect(r).toEqual({ ok: true, value: { ...good, name: 'Zoë 田中' } })
  })

  it.each(['', '   '])('rejects an empty name %j alone', (name) => {
    const e = errorsOf(validateSignUp({ ...good, name }))
    expect(e.name).toMatch(/name/i)
    expect(e.email).toBeUndefined()
    expect(e.password).toBeUndefined()
  })

  it('rejects a name with a newline or control character', () => {
    expect(errorsOf(validateSignUp({ ...good, name: 'Ada\nLovelace' })).name).toMatch(/name/i)
    expect(errorsOf(validateSignUp({ ...good, name: 'Ada\u0000' })).name).toMatch(/name/i)
    expect(errorsOf(validateSignUp({ ...good, name: 'Ada\tL' })).name).toMatch(/name/i)
  })

  it('name boundary: 100 ok, 101 rejected', () => {
    expect(validateSignUp({ ...good, name: 'a'.repeat(100) }).ok).toBe(true)
    expect(errorsOf(validateSignUp({ ...good, name: 'a'.repeat(101) })).name).toMatch(/name/i)
  })

  it('rejects an invalid email alone', () => {
    const e = errorsOf(validateSignUp({ ...good, email: 'nope' }))
    expect(e.email).toMatch(/email/i)
    expect(e.name).toBeUndefined()
    expect(e.password).toBeUndefined()
  })

  it.each(['a@b', 'a b@c.com', '@c.com', 'a@@c.com', 'a@c.', 'a@c .com', 'abc', ''])(
    'rejects email %j',
    (email) => {
      expect(errorsOf(validateSignUp({ ...good, email })).email).toMatch(/email/i)
    },
  )

  it('email boundary: 254 ok, 255 rejected', () => {
    const make = (n: number) => 'a'.repeat(n - '@example.com'.length) + '@example.com'
    expect(validateSignUp({ ...good, email: make(254) }).ok).toBe(true)
    expect(errorsOf(validateSignUp({ ...good, email: make(255) })).email).toMatch(/email/i)
  })

  it('password boundary: 7 rejected, 8 ok, 128 ok, 129 rejected', () => {
    expect(errorsOf(validateSignUp({ ...good, password: 'a'.repeat(7) })).password).toMatch(/8|short|least/i)
    expect(validateSignUp({ ...good, password: 'a'.repeat(8) }).ok).toBe(true)
    expect(validateSignUp({ ...good, password: 'a'.repeat(128) }).ok).toBe(true)
    expect(errorsOf(validateSignUp({ ...good, password: 'a'.repeat(129) })).password).toMatch(/128|long/i)
  })

  it('does not count surrounding spaces away: 8 spaces is a valid length and is kept', () => {
    const r = validateSignUp({ ...good, password: '        ' })
    expect(r).toEqual({ ok: true, value: { ...good, password: '        ' } })
  })

  it('reports all three errors at once', () => {
    const e = errorsOf(validateSignUp({ name: '', email: 'x', password: 'short' }))
    expect(e.name).toMatch(/name/i)
    expect(e.email).toMatch(/email/i)
    expect(e.password).toMatch(/8|short|least/i)
  })

  it('does not throw on non-string values and reports errors', () => {
    const bad = { name: undefined, email: undefined, password: undefined } as unknown as SignUpInput
    let r: ReturnType<typeof validateSignUp> | undefined
    expect(() => {
      r = validateSignUp(bad)
    }).not.toThrow()
    const e = errorsOf(r!)
    expect(e.name).toBeDefined()
    expect(e.email).toBeDefined()
    expect(e.password).toBeDefined()
    expect(() => validateSignUp({ name: 5, email: null, password: {} } as unknown as SignUpInput)).not.toThrow()
  })
})

describe('validateSignIn', () => {
  const ok: SignInInput = { email: 'ada@example.com', password: 'x' }

  it('lower-cases and trims the email and keeps the password as typed', () => {
    expect(validateSignIn({ email: ' Foo@Example.COM ', password: ' p ' })).toEqual({
      ok: true,
      value: { email: 'foo@example.com', password: ' p ' },
    })
  })

  it('has no minimum password length', () => {
    expect(validateSignIn(ok).ok).toBe(true)
  })

  it('rejects an empty password alone', () => {
    const e = errorsOf(validateSignIn({ ...ok, password: '' }))
    expect(e.password).toBeDefined()
    expect(e.email).toBeUndefined()
  })

  it('password boundary: 128 ok, 129 rejected', () => {
    expect(validateSignIn({ ...ok, password: 'a'.repeat(128) }).ok).toBe(true)
    expect(errorsOf(validateSignIn({ ...ok, password: 'a'.repeat(129) })).password).toMatch(/128|long/i)
  })

  it.each(['a@b', 'a b@c.com', '@c.com', 'a@@c.com', 'a@c.', ''])('rejects email %j', (email) => {
    expect(errorsOf(validateSignIn({ ...ok, email })).email).toMatch(/email/i)
  })

  it('email boundary: 254 ok, 255 rejected', () => {
    const make = (n: number) => 'a'.repeat(n - '@example.com'.length) + '@example.com'
    expect(validateSignIn({ ...ok, email: make(254) }).ok).toBe(true)
    expect(errorsOf(validateSignIn({ ...ok, email: make(255) })).email).toMatch(/email/i)
  })

  it('reports both errors at once and never throws on non-strings', () => {
    const e = errorsOf(validateSignIn({ email: 'x', password: '' }))
    expect(e.email).toBeDefined()
    expect(e.password).toBeDefined()
    const bad = { email: undefined, password: undefined } as unknown as SignInInput
    expect(() => validateSignIn(bad)).not.toThrow()
    expect(validateSignIn(bad).ok).toBe(false)
  })
})
