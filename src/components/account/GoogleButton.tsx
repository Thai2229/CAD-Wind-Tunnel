import { useState } from 'react'
import { authClient } from '../../lib/authClient'
import { describeAuthError } from '../../lib/authError'
import { FormError } from './FormMessages'

// Sends the browser to Google. Google accounts skip the email code. Rendered only when the server has Google set up.
export function GoogleButton({ label }: { label: string }) {
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const go = async () => {
    setError(null)
    setPending(true)
    try {
      const result = await authClient.signIn.social({ provider: 'google', callbackURL: window.location.origin + '/' })
      if (result.error) {
        setError(describeAuthError(result.error))
        setPending(false)
      }
    } catch (err) {
      setError(describeAuthError(err))
      setPending(false)
    }
  }

  return (
    <div className="google">
      <div className="divider">
        <span>or</span>
      </div>
      <button type="button" className="btn btn-wide" onClick={go} disabled={pending}>
        {label}
      </button>
      <p className="hint">Google accounts skip the email code.</p>
      <FormError message={error} />
    </div>
  )
}
