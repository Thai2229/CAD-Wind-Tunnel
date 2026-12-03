import { useEffect, useState, type FormEvent } from 'react'
import { authClient } from '../../lib/authClient'
import { describeAuthError } from '../../lib/authError'
import { validateVerificationCode } from '../../lib/authForm'
import { maskEmail, resendWaitSeconds } from '../../lib/authView'
import { FormError, Notice } from './FormMessages'
import { TextField } from './TextField'
import { focusField } from './helpers'

const RESEND_COOLDOWN_SECONDS = 60

type Props = {
  email: string
  onVerified: () => void
  onBack: () => void
}

// The 6 digit code screen. The server has just mailed a code, so the resend button starts on its cooldown.
export function VerifyForm({ email, onVerified, onBack }: Props) {
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState<string | undefined>(undefined)
  const [formError, setFormError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [lastSent, setLastSent] = useState<number | null>(() => Date.now())
  const [now, setNow] = useState(() => Date.now())

  const wait = resendWaitSeconds(lastSent, now, RESEND_COOLDOWN_SECONDS)
  const cooling = wait > 0
  // tick only while a cooldown runs; a new resend starts it again
  useEffect(() => {
    if (!cooling) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [cooling])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError(null)
    setNotice(null)
    const checked = validateVerificationCode(code)
    if (!checked.ok) {
      setCodeError(checked.error)
      focusField('account-code')
      return
    }
    setCodeError(undefined)
    setPending(true)
    try {
      const result = await authClient.emailOtp.verifyEmail({ email, otp: checked.value })
      if (result.error) {
        setFormError(describeAuthError(result.error))
        setCode('')
        focusField('account-code')
      } else {
        onVerified()
      }
    } catch (err) {
      setFormError(describeAuthError(err))
    } finally {
      setPending(false)
    }
  }

  const resend = async () => {
    setFormError(null)
    setNotice(null)
    setPending(true)
    try {
      const result = await authClient.emailOtp.sendVerificationOtp({ email, type: 'email-verification' })
      if (result.error) {
        setFormError(describeAuthError(result.error))
      } else {
        setNotice('A new code is on its way.')
        setCode('')
        focusField('account-code')
      }
      const sentAt = Date.now()
      setLastSent(sentAt)
      setNow(sentAt)
    } catch (err) {
      setFormError(describeAuthError(err))
    } finally {
      setPending(false)
    }
  }

  let resendLabel = 'Send a new code'
  if (wait > 0) resendLabel = `Send a new code in ${wait}s`
  let submitLabel = 'Verify email'
  if (pending) submitLabel = 'Please wait...'

  return (
    <form onSubmit={submit} noValidate>
      <p className="muted">
        We sent a 6 digit code to <span className="num">{maskEmail(email)}</span>. It is valid for 10 minutes.
      </p>
      <TextField
        id="account-code"
        label="Code"
        type="text"
        className="otp-input num"
        value={code}
        autoComplete="one-time-code"
        inputMode="numeric"
        maxLength={12}
        error={codeError}
        onChange={setCode}
      />
      <Notice message={notice} />
      <FormError message={formError} focus={false} />
      <button type="submit" className="btn btn-primary btn-wide" disabled={pending}>
        {submitLabel}
      </button>
      <div className="link-row">
        <button type="button" className="link-btn" onClick={resend} disabled={pending || wait > 0}>
          {resendLabel}
        </button>
        <button type="button" className="link-btn" onClick={onBack}>
          Back
        </button>
      </div>
    </form>
  )
}
