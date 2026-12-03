import { useState, type FormEvent } from 'react'
import { authClient } from '../../lib/authClient'
import { describeAuthError } from '../../lib/authError'
import { validateSignUp, type FieldErrors } from '../../lib/authForm'
import type { AuthConfig } from '../../lib/authConfig'
import { GoogleButton } from './GoogleButton'
import { FormError } from './FormMessages'
import { PasswordField } from './PasswordField'
import { TextField } from './TextField'
import { TurnstileWidget } from './TurnstileWidget'
import { captchaMisconfigured, focusField } from './helpers'

type Props = {
  config: AuthConfig
  /** the account was created and the server has mailed a code */
  onCreated: (email: string) => void
}

export function SignUpForm({ config, onCreated }: Props) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const blocked = captchaMisconfigured(config.captcha)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError(null)
    if (blocked) return
    const checked = validateSignUp({ name, email, password })
    if (!checked.ok) {
      setErrors(checked.errors)
      if (checked.errors.name) focusField('account-name')
      else if (checked.errors.email) focusField('account-email')
      else focusField('account-password')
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
      const result = await authClient.signUp.email({
        name: checked.value.name,
        email: checked.value.email,
        password: checked.value.password,
        fetchOptions: { headers },
      })
      if (result.error) {
        setFormError(describeAuthError(result.error))
      } else {
        setPassword('')
        onCreated(checked.value.email)
      }
    } catch (err) {
      setFormError(describeAuthError(err))
    } finally {
      setPending(false)
      // a Turnstile token works once, so every attempt needs a fresh one
      setResetKey((n) => n + 1)
    }
  }

  let submitLabel = 'Create account'
  if (pending) submitLabel = 'Please wait...'

  return (
    <form onSubmit={submit} noValidate>
      <TextField id="account-name" label="Name" type="text" value={name} autoComplete="name" error={errors.name} onChange={setName} />
      <TextField id="account-email" label="Email" type="email" value={email} autoComplete="email" error={errors.email} onChange={setEmail} />
      <PasswordField id="account-password" label="Password" value={password} autoComplete="new-password" error={errors.password} onChange={setPassword} />
      <TurnstileWidget captcha={config.captcha} onToken={setToken} resetKey={resetKey} />
      <FormError message={formError} />
      <button type="submit" className="btn btn-primary btn-wide" disabled={pending || blocked}>
        {submitLabel}
      </button>
      {config.google && <GoogleButton label="Sign up with Google" />}
    </form>
  )
}
