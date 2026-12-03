import { createHmac } from 'node:crypto'

// The throttle HMAC key is derived from the auth secret, so the secret itself is never used as a key here.
export function throttleSecret(secret: string): string {
  return createHmac('sha256', secret).update('cad-wind-tunnel:throttle:v1').digest('hex')
}
