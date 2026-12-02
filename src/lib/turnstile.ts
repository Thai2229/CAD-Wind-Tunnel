export const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

export type TurnstileOptions = {
  sitekey: string
  callback: (token: string) => void
  'expired-callback': () => void
  'error-callback': () => void
  theme?: 'dark' | 'light' | 'auto'
}

export type TurnstileApi = {
  render: (container: HTMLElement, options: TurnstileOptions) => string
  reset: (widgetId: string) => void
  remove: (widgetId: string) => void
}

type LoaderEnv = {
  getApi: () => TurnstileApi | undefined
  addScript: (src: string, onLoad: () => void, onError: () => void) => void
}

// Loads the Turnstile script once. Concurrent callers share one script tag; a failed load can be retried.
export function createTurnstileLoader(env: LoaderEnv): () => Promise<TurnstileApi> {
  let pending: Promise<TurnstileApi> | null = null
  return () => {
    const ready = env.getApi()
    if (ready) return Promise.resolve(ready)
    if (pending) return pending
    pending = new Promise<TurnstileApi>((resolve, reject) => {
      env.addScript(
        TURNSTILE_SCRIPT,
        () => {
          const api = env.getApi()
          if (api) resolve(api)
          else reject(new Error('Turnstile script loaded without its API'))
        },
        () => reject(new Error('Turnstile script failed to load')),
      )
    })
    // forget a failure so the next call tries again (the failed script tag is removed by addScript's caller)
    pending.catch(() => {
      pending = null
    })
    return pending
  }
}

// The browser loader: injects one <script> tag and reads window.turnstile.
export const loadTurnstile = createTurnstileLoader({
  getApi: () => (window as unknown as { turnstile?: TurnstileApi }).turnstile,
  addScript: (src, onLoad, onError) => {
    const tag = document.createElement('script')
    tag.src = src
    tag.async = true
    tag.onload = onLoad
    tag.onerror = () => {
      tag.remove()
      onError()
    }
    document.head.appendChild(tag)
  },
})

// The three callbacks a widget needs, kept apart from React so they can be tested. A new good token clears any
// earlier problem message; expiry and errors drop the token.
export function widgetHandlers(onToken: (token: string | null) => void, setProblem: (message: string | null) => void) {
  return {
    callback: (token: string) => {
      setProblem(null)
      onToken(token)
    },
    expired: () => {
      onToken(null)
      setProblem('The bot check expired. Complete it again.')
    },
    error: () => {
      onToken(null)
      setProblem('The bot check could not run. Retry it.')
    },
  }
}
