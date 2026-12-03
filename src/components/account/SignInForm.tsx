import { useState, type FormEvent } from 'react'
import { authClient } from '../../lib/authClient'
import { describeAuthError, isEmailNotVerifiedError } from '../../lib/authError'
import { validateSignIn, type FieldErrors } from '../../lib/authForm'
import type { AuthConfig } from '../../lib/authConfig'
import { GoogleButton } from './GoogleButton'
import { FormError, Notice } from './FormMessages'
import { PasswordField } from './PasswordField'
import { TextField } from './TextField'
import { focusField } from './helpers'

type Props = {
  config: AuthConfig
  notice: string | null
  /** the address typed on another screen, so Back does not lose it */
  initialEmail: string
  /** an unverified account signed in: the server has mailed a new code */
  onNeedsVerify: (email: string) => void
  onForgot: () => void
  onSignedIn: () => void
}

export function SignInForm({ config, notice, initialEmail, onNeedsVerify, onForgot, onSignedIn }: Props) {
  const [email, setEmail] = useState(initialEmail)
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError(null)
    const checked = validateSignIn({ email, password })
    if (!checked.ok) {
      setErrors(checked.errors)
      if (checked.errors.email) focusField('account-email')
      else focusField('account-password')
      return
    }
    setErrors({})
    setPending(true)
    try {
      const result = await authClient.signIn.email({ email: checked.value.email, password: checked.value.password })
      if (!result.error) {
        setPassword('')
        onSignedIn()
      } else if (isEmailNotVerifiedError(result.error)) {
        setPassword('')
        onNeedsVerify(checked.value.email)
      } else {
        setFormError(describeAuthError(result.error))
      }
    } catch (err) {
      setFormError(describeAuthError(err))
    } finally {
      setPending(false)
    }
  }

  let submitLabel = 'Sign in'
  if (pending) submitLabel = 'Please wait...'

  return (
    <form onSubmit={submit} noValidate>
      <Notice message={notice} />
      <TextField id="account-email" label="Email" type="email" value={email} autoComplete="email" error={errors.email} onChange={setEmail} />
      <PasswordField id="account-password" label="Password" value={password} autoComplete="current-password" error={errors.password} onChange={setPassword} />
      <FormError message={formError} />
      <button type="submit" className="btn btn-primary btn-wide" disabled={pending}>
        {submitLabel}
      </button>
      <button type="button" className="link-btn" onClick={onForgot}>
        Forgot password?
      </button>
      {config.google && <GoogleButton label="Continue with Google" />}
    </form>
  )
}
