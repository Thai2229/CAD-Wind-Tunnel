import { useState, type FormEvent } from 'react'
import { authClient } from '../../lib/authClient'
import { describeAuthError } from '../../lib/authError'
import { validateForgotPassword, type FieldErrors } from '../../lib/authForm'
import type { AuthConfig } from '../../lib/authConfig'
import { FormError, Notice } from './FormMessages'
import { TextField } from './TextField'
import { TurnstileWidget } from './TurnstileWidget'
import { captchaMisconfigured, focusField } from './helpers'

// The same wording whether or not the address has an account.
export const FORGOT_NEUTRAL = 'If that address has an account, a reset link is on its way.'

type Props = {
  config: AuthConfig
  /** shown above the form, e.g. when a reset link was dead */
  startNotice: string | null
  /** back to sign-in with whatever address was typed */
  onBack: (email: string) => void
}

export function ForgotForm({ config, startNotice, onBack }: Props) {
  const [email, setEmail] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const blocked = captchaMisconfigured(config.captcha)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError(null)
    setNotice(null)
    if (blocked) return
    const checked = validateForgotPassword({ email })
    if (!checked.ok) {
      setErrors(checked.errors)
      focusField('account-email')
      return
    }
    setErrors({})
    if (config.captcha.enabled && !token) {
      setFormError('Complete the bot check first.')
      return
    }
    setPending(true)
    try {
      const headers: Record<string, string> = {}
      if (token) headers['x-captcha-response'] = token
      const result = await authClient.requestPasswordReset({
        email: checked.value.email,
        redirectTo: window.location.origin + '/?view=reset',
        fetchOptions: { headers },
      })
      // These failures say nothing about the account (bot check, limits, service down), so they may be shown.
      if (result.error) setFormError(describeAuthError(result.error))
      else setNotice(FORGOT_NEUTRAL)
    } catch (err) {
      setFormError(describeAuthError(err))
    } finally {
      setPending(false)
      setResetKey((n) => n + 1)
    }
  }

  let submitLabel = 'Send reset link'
  if (pending) submitLabel = 'Please wait...'

  return (
    <form onSubmit={submit} noValidate>
      <Notice message={startNotice} />
      <p className="muted">Enter your email and we will send a link to choose a new password.</p>
      <TextField id="account-email" label="Email" type="email" value={email} autoComplete="email" error={errors.email} onChange={setEmail} />
      <TurnstileWidget captcha={config.captcha} onToken={setToken} resetKey={resetKey} unavailable="Password reset is temporarily unavailable." />
      <Notice message={notice} />
      <FormError message={formError} />
      <button type="submit" className="btn btn-primary btn-wide" disabled={pending || blocked}>
        {submitLabel}
      </button>
      <button type="button" className="link-btn" onClick={() => onBack(email)}>
        Back to sign in
      </button>
    </form>
  )
}
