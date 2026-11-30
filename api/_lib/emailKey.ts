import { createHmac } from 'node:crypto'

const ACTION = /^[a-z0-9-]{1,40}$/

function plausible(email: string): boolean {
  if (email.length > 254) {
    return false
  }
  for (const char of email) {
    const code = char.charCodeAt(0)
    if (code < 0x20 || code === 0x7f || /\s/.test(char)) {
      return false
    }
  }
  const parts = email.split('@')
  return parts.length === 2 && parts[0] !== '' && parts[1] !== ''
}

// A keyed hash of the email, so throttle rows never hold an address. null means the input is not usable.
export function emailThrottleKey(email: string, action: string, secret: string): string | null {
  if (typeof email !== 'string' || typeof action !== 'string' || typeof secret !== 'string') {
    return null
  }
  const normal = email.trim().toLowerCase()
  if (!plausible(normal) || !ACTION.test(action) || secret.length < 16) {
    return null
  }
  return action + ':' + createHmac('sha256', secret).update(normal).digest('hex')
}
