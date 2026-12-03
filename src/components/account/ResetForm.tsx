import { useState, type FormEvent } from 'react'
import { authClient } from '../../lib/authClient'
import { describeAuthError } from '../../lib/authError'
import { validateNewPassword, type NewPasswordErrors } from '../../lib/authForm'
import { FormError } from './FormMessages'
import { PasswordField } from './PasswordField'
import { TextField } from './TextField'
import { focusField } from './helpers'

type Props = {
  token: string
  onDone: () => void
  onRequestNew: () => void
}

// Choose a new password after following the reset link. The token was read once from the link and is already gone
// from the address bar; it lives only in memory, so a reload needs a new link.
export function ResetForm({ token, onDone, onRequestNew }: Props) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<NewPasswordErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError(null)
    const checked = validateNewPassword({ password, confirm })
    if (!checked.ok) {
      setErrors(checked.errors)
      if (checked.errors.password) focusField('account-password')
      else focusField('account-confirm')
      return
    }
    setErrors({})
    setPending(true)
    try {
      const result = await authClient.resetPassword({ newPassword: checked.value.password, token })
      if (result.error) {
        setFormError(describeAuthError(result.error))
      } else {
        setPassword('')
        setConfirm('')
        onDone()
      }
    } catch (err) {
      setFormError(describeAuthError(err))
    } finally {
      setPending(false)
    }
  }

  let submitLabel = 'Set new password'
  if (pending) submitLabel = 'Please wait...'

  return (
    <form onSubmit={submit} noValidate>
      <p className="muted">Choose a new password for your account.</p>
      <PasswordField id="account-password" label="New password" value={password} autoComplete="new-password" error={errors.password} onChange={setPassword} />
      <TextField id="account-confirm" label="Confirm new password" type="password" value={confirm} autoComplete="new-password" error={errors.confirm} onChange={setConfirm} />
      <FormError message={formError} />
      <button type="submit" className="btn btn-primary btn-wide" disabled={pending}>
        {submitLabel}
      </button>
      <button type="button" className="link-btn" onClick={onRequestNew}>
        Request a new link
      </button>
    </form>
  )
}
