import { useEffect, useRef, useState } from 'react'
import { authClient } from '../lib/authClient'
import type { AuthConfig } from '../lib/authConfig'
import { describeAuthError } from '../lib/authError'
import { takeResetParams, type AuthView, type ResetLink } from '../lib/authView'
import type { LengthUnit } from '../lib/aero'
import { cx } from '../lib/cx'
import { MyModels } from './MyModels'
import { ForgotForm } from './account/ForgotForm'
import { FormError } from './account/FormMessages'
import { ResetForm } from './account/ResetForm'
import { SignInForm } from './account/SignInForm'
import { SignUpForm } from './account/SignUpForm'
import { VerifyForm } from './account/VerifyForm'

// The reset link is read exactly once, on the first render, and the token is removed from the address bar at once
// (so it does not stay in the history entry, a bookmark or a reload). The memo makes the read safe if React runs the
// initializer twice (StrictMode) or throws a first render away; it is emptied after mount so the token then lives only
// in component state.
let pendingLink: ResetLink | null = null
function takeLinkOnce(): ResetLink {
  if (!pendingLink) {
    pendingLink = takeResetParams(window.location.search)
    if (pendingLink.fromLink) {
      window.history.replaceState(window.history.state, '', window.location.pathname + pendingLink.cleaned + window.location.hash)
    }
  }
  return pendingLink
}

const TITLES: Record<AuthView, string> = {
  signin: 'Account',
  signup: 'Account',
  verify: 'Confirm your email',
  forgot: 'Reset your password',
  reset: 'New password',
}

const CHANGED_SIGNED_OUT = 'Your password was changed. Sign in with the new password.'
const CHANGED_SIGNED_IN = 'Your password was changed.'

// Optional account area. The tunnel never needs it; it only shows up when the server reports sign-in is set up.
export default function AccountPanel({
  config,
  file,
  unit,
  onOpen,
}: {
  config: AuthConfig
  file: File | null
  unit: LengthUnit
  onOpen: (file: File, unit: LengthUnit) => void
}) {
  const session = authClient.useSession()
  const [link] = useState(takeLinkOnce)
  useEffect(() => {
    pendingLink = null
  }, [])
  // token only in memory; null after use or after "Request a new link"
  const [token, setToken] = useState<string | null>(link.token)
  // a reset link's screens show even when someone is signed in
  const [fromLink, setFromLink] = useState(link.fromLink)
  const [view, setView] = useState<AuthView>(() => {
    if (link.token) return 'reset'
    if (link.fromLink) return 'forgot'
    return 'signin'
  })
  const [pendingEmail, setPendingEmail] = useState('')
  const [passwordChanged, setPasswordChanged] = useState(false)
  const [signOutError, setSignOutError] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)
  const section = useRef<HTMLElement>(null)
  const previousView = useRef<AuthView>(view)

  // After a screen change move focus into the new screen: its first field, or its heading.
  useEffect(() => {
    if (previousView.current === view) return
    const before = previousView.current
    previousView.current = view
    const toggle = (v: AuthView) => v === 'signin' || v === 'signup'
    if (toggle(before) && toggle(view)) return
    const first = section.current?.querySelector<HTMLElement>('form input:not([type=checkbox])')
    if (first) first.focus()
    else section.current?.querySelector<HTMLElement>('h2')?.focus()
  }, [view])

  const user = session.data?.user
  // "Checking your session" is for the first load only: a later refetch (after sign-up or sign-in) must not replace
  // the form on screen, which would throw away what was typed and the resend cooldown.
  const [sessionKnown, setSessionKnown] = useState(false)
  const pending = session.isPending
  if (!pending && !sessionKnown) setSessionKnown(true)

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

  const toSignIn = () => {
    setPasswordChanged(false)
    setView('signin')
  }

  // reset link screens beat everything else on screen
  if (fromLink && view === 'reset' && token) {
    return (
      <section className="group" ref={section}>
        <h2 tabIndex={-1}>{TITLES.reset}</h2>
        <ResetForm
          token={token}
          onDone={() => {
            // the server signs the account out everywhere on a reset, so ask who is signed in now
            setToken(null)
            setFromLink(false)
            setPasswordChanged(true)
            setView('signin')
            void session.refetch()
          }}
          onRequestNew={() => {
            setToken(null)
            setView('forgot')
          }}
        />
      </section>
    )
  }

  if (fromLink && view === 'forgot') {
    return (
      <section className="group" ref={section}>
        <h2 tabIndex={-1}>{TITLES.forgot}</h2>
        <ForgotForm
          config={config}
          startNotice={link.notice}
          onBack={(email) => {
            setPendingEmail(email)
            setFromLink(false)
            toSignIn()
          }}
        />
      </section>
    )
  }

  if (pending && !user && !sessionKnown) {
    return (
      <section className="group">
        <h2>Account</h2>
        <p className="muted">Checking your session...</p>
      </section>
    )
  }

  if (user) {
    return (
      <>
        <section className="group" ref={section}>
          <h2 tabIndex={-1}>Account</h2>
          {passwordChanged && (
            <p className="notice" role="status">
              {CHANGED_SIGNED_IN}{' '}
              <button type="button" className="link-btn" onClick={() => setPasswordChanged(false)}>
                Dismiss
              </button>
            </p>
          )}
          <p className="account-name">{user.name}</p>
          <p className="muted account-email">{user.email}</p>
          <button type="button" className="btn" onClick={signOut} disabled={signingOut}>
            Sign out
          </button>
          <FormError message={signOutError} />
        </section>
        <MyModels file={file} unit={unit} onOpen={onOpen} />
      </>
    )
  }

  const signingUp = view === 'signup'
  const showToggle = view === 'signin' || view === 'signup'
  let signInNotice: string | null = null
  if (passwordChanged) signInNotice = CHANGED_SIGNED_OUT

  return (
    <section className="group" ref={section}>
      <h2 tabIndex={-1}>{TITLES[view]}</h2>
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
              setPasswordChanged(false)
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
          notice={signInNotice}
          initialEmail={pendingEmail}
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
      {view === 'forgot' && (
        <ForgotForm
          config={config}
          startNotice={null}
          onBack={(email) => {
            setPendingEmail(email)
            toSignIn()
          }}
        />
      )}
      <p className="hint">Sign in is only needed to save models. The tunnel works without it.</p>
    </section>
  )
}
