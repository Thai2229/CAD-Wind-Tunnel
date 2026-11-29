import { createAuthClient } from '@neon/auth'
import { BetterAuthReactAdapter } from '@neon/auth/react/adapters'

function create(url: string) {
  return createAuthClient(url, { adapter: BetterAuthReactAdapter() })
}

// Only created when this build has an Auth URL; without it the app has no account UI at all.
export const AUTH_URL: string | undefined = import.meta.env.VITE_NEON_AUTH_URL

let client: ReturnType<typeof create> | null = null
if (AUTH_URL) client = create(AUTH_URL)

export const authClient = client
