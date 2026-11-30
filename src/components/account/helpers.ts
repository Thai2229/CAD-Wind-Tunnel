import type { AuthConfig } from '../../lib/authConfig'

// Moves keyboard focus to a field by id (used for the first invalid field after a failed check).
export function focusField(id: string) {
  document.getElementById(id)?.focus()
}

// True when the bot check is on but the site key is missing: forms must refuse to submit.
export function captchaMisconfigured(captcha: AuthConfig['captcha']): boolean {
  return captcha.enabled && !captcha.siteKey
}
