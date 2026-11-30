import { createAuthClient } from 'better-auth/react'
import { emailOTPClient } from 'better-auth/client/plugins'

// Same origin as the page (no baseURL): the server is api/auth.ts, reached at /api/auth/*.
export const authClient = createAuthClient({ plugins: [emailOTPClient()] })
