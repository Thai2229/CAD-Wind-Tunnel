import { useState } from 'react'
import { authClient } from '../lib/authClient'
import type { AuthConfig } from '../lib/authConfig'
import { describeAuthError } from '../lib/authError'
import { readResetParams, type AuthView } from '../lib/authView'
import { cx } from '../lib/cx'
import { ForgotForm } from './account/ForgotForm'
import { FormError } from './account/FormMessages'
import { ResetForm } from './account/ResetForm'
import { SignInForm } from './account/SignInForm'
import { SignUpForm } from './account/SignUpForm'
import { VerifyForm } from './account/VerifyForm'

// Removes ?view=reset&token=... from the address so the token does not stay in the history entry or a reload.
function clearResetParams() {
  const url = new URL(window.location.href)
  url.searchParams.delete('view')
  url.searchParams.delete('token')
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}

const TITLES: Record<AuthView, string> = {
  signin: 'Account',
  signup: 'Account',
  verify: 'Confirm your email',
  forgot: 'Reset your password',
  reset: 'New password',
}

// Optional account area. The tunnel never needs it; it only shows up when the server reports sign-in is set up.
export default function AccountPanel({ config }: { config: AuthConfig }) {
  const session = authClient.useSession()
  const [reset] = useState(() => readResetParams(window.location.search))
  const [view, setView] = useState<AuthView>(() => {
    if (reset) return 'reset'
    return 'signin'
  })
  const [pendingEmail, setPendingEmail] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [signOutError, setSignOutError] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)

  const user = session.data?.user

  const signOut = async () => {
    setSignOutError(null)
    setSigningOut(true)
    try {
      const result = await authClient.signOut()
      if (result.error) setSignOutError(describeAuthError(result.error))
      else setView('signin')
    } catch (err) {
      setSignOutError(describeAuthError(err))
    } finally {
      setSigningOut(false)
    }
  }

  // a reset link beats everything else on screen
  if (view === 'reset' && reset) {
    return (
      <section className="group">
        <h2>{TITLES.reset}</h2>
        <ResetForm
          token={reset.token}
          onDone={() => {
            clearResetParams()
            setNotice('Your password was changed. Sign in with the new password.')
            setView('signin')
          }}
          onRequestNew={() => {
            clearResetParams()
            setView('forgot')
          }}
        />
      </section>
    )
  }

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
        <button type="button" className="btn" onClick={signOut} disabled={signingOut}>
          Sign out
        </button>
        <FormError message={signOutError} />
      </section>
    )
  }

  const toSignIn = () => {
    setNotice(null)
    setView('signin')
  }
  const signingUp = view === 'signup'
  const showToggle = view === 'signin' || view === 'signup'

  return (
    <section className="group">
      <h2>{TITLES[view]}</h2>
      {showToggle && (
        <div className="segmented" role="group" aria-label="Account form">
          <button type="button" className={cx('btn', !signingUp && 'is-active')} aria-pressed={!signingUp} onClick={toSignIn}>
            Sign in
          </button>
          <button
            type="button"
            className={cx('btn', signingUp && 'is-active')}
            aria-pressed={signingUp}
            onClick={() => {
              setNotice(null)
              setView('signup')
            }}
          >
            Create account
          </button>
        </div>
      )}
      {view === 'signin' && (
        <SignInForm
          config={config}
          notice={notice}
          onForgot={() => setView('forgot')}
          onSignedIn={() => void session.refetch()}
          onNeedsVerify={(email) => {
            setPendingEmail(email)
            setView('verify')
          }}
        />
      )}
      {view === 'signup' && (
        <SignUpForm
          config={config}
          onCreated={(email) => {
            setPendingEmail(email)
            setView('verify')
          }}
        />
      )}
      {view === 'verify' && <VerifyForm email={pendingEmail} onVerified={() => void session.refetch()} onBack={toSignIn} />}
      {view === 'forgot' && <ForgotForm config={config} onBack={toSignIn} />}
      <p className="hint">Sign in is only needed to save models. The tunnel works without it.</p>
    </section>
  )
}
