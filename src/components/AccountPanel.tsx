import { useState, type FormEvent } from 'react'
import { authClient } from '../lib/authClient'
import { describeAuthError } from '../lib/authError'
import { validateSignIn, validateSignUp, type FieldErrors } from '../lib/authForm'
import { cx } from '../lib/cx'

type Mode = 'signin' | 'signup'

type FieldProps = {
  id: string
  label: string
  type: string
  value: string
  autoComplete: string
  error: string | undefined
  onChange: (v: string) => void
}

function TextField({ id, label, type, value, autoComplete, error, onChange }: FieldProps) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={type}
        value={value}
        autoComplete={autoComplete}
        aria-invalid={error !== undefined}
        aria-describedby={`${id}-error`}
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="field-error" id={`${id}-error`} role="alert">
        {error}
      </p>
    </div>
  )
}

// Optional account area: sign up, sign in and sign out. The tunnel never requires it.
export default function AccountPanel() {
  const [mode, setMode] = useState<Mode>('signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const session = authClient?.useSession()

  if (!authClient || !session) return null
  const client = authClient

  const resetForm = () => {
    setPassword('')
    setShowPassword(false)
    setErrors({})
    setFormError(null)
  }

  const switchMode = (next: Mode) => {
    setMode(next)
    resetForm()
  }

  // Moves keyboard focus to the first field that failed the client-side checks.
  const focusFirstInvalid = (found: FieldErrors) => {
    for (const key of ['name', 'email', 'password'] as const) {
      if (found[key]) {
        document.getElementById(`account-${key}`)?.focus()
        return
      }
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError(null)
    const checked = validateSignUpOrIn()
    if (!checked) return
    setPending(true)
    try {
      let result
      if (mode === 'signup') {
        result = await client.signUp.email({ email: checked.email, password: checked.password, name: checked.name })
      } else {
        result = await client.signIn.email({ email: checked.email, password: checked.password })
      }
      if (result.error) {
        setFormError(describeAuthError(result.error))
      } else {
        setPassword('')
      }
    } catch (err) {
      setFormError(describeAuthError(err))
    } finally {
      setPending(false)
    }
  }

  // Runs the client-side checks before any network call; returns the clean values or null.
  function validateSignUpOrIn(): { name: string; email: string; password: string } | null {
    if (mode === 'signup') {
      const r = validateSignUp({ name, email, password })
      if (!r.ok) {
        setErrors(r.errors)
        focusFirstInvalid(r.errors)
        return null
      }
      setErrors({})
      return r.value
    }
    const r = validateSignIn({ email, password })
    if (!r.ok) {
      setErrors(r.errors)
      focusFirstInvalid(r.errors)
      return null
    }
    setErrors({})
    return { name: '', ...r.value }
  }

  const signOut = async () => {
    setFormError(null)
    setPending(true)
    try {
      const result = await client.signOut()
      if (result.error) {
        setFormError(describeAuthError(result.error))
      } else {
        resetForm()
      }
    } catch (err) {
      setFormError(describeAuthError(err))
    } finally {
      setPending(false)
    }
  }

  const user = session.data?.user

  if (session.isPending && !user) {
    return (
      <section className="group">
        <h2>Account</h2>
        <p className="muted">Checking your session...</p>
      </section>
    )
  }

  if (user) {
    return (
      <section className="group">
        <h2>Account</h2>
        <p className="account-name">{user.name}</p>
        <p className="muted account-email">{user.email}</p>
        <button type="button" className="btn" onClick={signOut} disabled={pending}>
          Sign out
        </button>
        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}
      </section>
    )
  }

  const signingUp = mode === 'signup'
  let passwordAutocomplete = 'current-password'
  let submitLabel = 'Sign in'
  if (signingUp) {
    passwordAutocomplete = 'new-password'
    submitLabel = 'Create account'
  }
  let passwordType = 'password'
  if (showPassword) passwordType = 'text'

  return (
    <section className="group">
      <h2>Account</h2>
      <div className="segmented" role="group" aria-label="Account form">
        <button type="button" className={cx('btn', !signingUp && 'is-active')} aria-pressed={!signingUp} onClick={() => switchMode('signin')}>
          Sign in
        </button>
        <button type="button" className={cx('btn', signingUp && 'is-active')} aria-pressed={signingUp} onClick={() => switchMode('signup')}>
          Create account
        </button>
      </div>
      <form onSubmit={submit} noValidate>
        {signingUp && (
          <TextField id="account-name" label="Name" type="text" value={name} autoComplete="name" error={errors.name} onChange={setName} />
        )}
        <TextField id="account-email" label="Email" type="email" value={email} autoComplete="email" error={errors.email} onChange={setEmail} />
        <TextField
          id="account-password"
          label="Password"
          type={passwordType}
          value={password}
          autoComplete={passwordAutocomplete}
          error={errors.password}
          onChange={setPassword}
        />
        <label className="toggle">
          <input type="checkbox" checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} />
          <span>Show password</span>
        </label>
        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}
        <button type="submit" className="btn btn-primary account-submit" disabled={pending}>
          {pending && 'Please wait...'}
          {!pending && submitLabel}
        </button>
      </form>
      <p className="hint">Sign in is only needed to save models. The tunnel works without it.</p>
    </section>
  )
}
