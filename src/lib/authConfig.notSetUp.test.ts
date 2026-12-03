import { describe, expect, it } from 'vitest'
import { fetchAuthConfig } from './authConfig'

describe('fetchAuthConfig when the server says accounts are not set up', () => {
  it('treats the JSON 404 as a definite no and does not retry', async () => {
    let calls = 0
    const notSetUp = async () => {
      calls += 1
      return Response.json({ error: 'Accounts are not set up' }, { status: 404 })
    }
    expect(await fetchAuthConfig(notSetUp, 5000, 5)).toBeNull()
    expect(calls).toBe(1)
  })
})
