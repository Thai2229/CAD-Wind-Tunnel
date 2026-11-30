import { useEffect, useRef, useState } from 'react'
import { loadTurnstile, type TurnstileApi } from '../../lib/turnstile'
import type { AuthConfig } from '../../lib/authConfig'

type Props = {
  captcha: AuthConfig['captcha']
  /** the single-use token, or null when there is none (not solved yet, expired or reset) */
  onToken: (token: string | null) => void
  /** change this number to reset the widget; a token works once, so forms do it after every attempt */
  resetKey: number
  /** shown instead of the widget when the bot check is on but the site key is missing */
  unavailable?: string
}

// Cloudflare Turnstile. Renders nothing when the bot check is off.
export function TurnstileWidget({ captcha, onToken, resetKey, unavailable = 'Sign-up is temporarily unavailable.' }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const widget = useRef<{ api: TurnstileApi; id: string } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const siteKey = captcha.siteKey
  const enabled = captcha.enabled

  useEffect(() => {
    if (!enabled || !siteKey || !box.current) return
    let alive = true
    const container = box.current
    setProblem(null)
    loadTurnstile().then(
      (api) => {
        if (!alive) return
        const id = api.render(container, {
          sitekey: siteKey,
          theme: 'dark',
          callback: (token) => onToken(token),
          'expired-callback': () => {
            onToken(null)
            setProblem('The bot check expired. Complete it again.')
          },
          'error-callback': () => {
            onToken(null)
            setProblem('The bot check could not run. Retry it.')
          },
        })
        widget.current = { api, id }
      },
      () => {
        if (alive) setProblem('The bot check could not load. Check your connection and retry.')
      },
    )
    return () => {
      alive = false
      if (widget.current) {
        widget.current.api.remove(widget.current.id)
        widget.current = null
      }
      onToken(null)
    }
  }, [enabled, siteKey, attempt, onToken])

  // tokens are single use: forget the old one and start a fresh challenge
  useEffect(() => {
    if (resetKey === 0) return
    onToken(null)
    if (widget.current) widget.current.api.reset(widget.current.id)
  }, [resetKey, onToken])

  if (!enabled) return null
  if (!siteKey) return (
      <p className="form-error" role="alert">
        {unavailable}
      </p>
    )
  return (
    <div className="captcha">
      <div ref={box} />
      {problem && (
        <p className="form-error" role="alert">
          {problem}{' '}
          <button type="button" className="link-btn" onClick={() => setAttempt((n) => n + 1)}>
            Retry
          </button>
        </p>
      )}
    </div>
  )
}
