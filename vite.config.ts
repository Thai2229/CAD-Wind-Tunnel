import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

import { authOrigin } from './src/lib/authOrigin.ts'
import { authDevPlugin } from './vite.authDev.ts'

// No 'unsafe-eval' here: occt-import-js needs it, so it runs in a worker whose script gets its own looser CSP header (see vercel.json).
function policy(authUrl: string | undefined): string {
  // the sign-in requests go to the Neon Auth origin; nothing else is added
  const connect = ["'self'", 'data:', 'blob:']
  const origin = authOrigin(authUrl)
  if (origin) connect.push(origin)
  return [
    "default-src 'self'",
    "script-src 'self'",
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    `connect-src ${connect.join(' ')}`,
    "worker-src 'self' blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join('; ')
}

// Build only: the dev server needs inline scripts and ws: for HMR.
function cspPlugin(authUrl: string | undefined): Plugin {
  return {
    name: 'csp-meta',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy(authUrl) }, injectTo: 'head-prepend' },
    ],
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const plugins = [react(), cspPlugin(env.VITE_NEON_AUTH_URL)]
  // Only for `npm run dev` (not build, not vitest), and only if .env.auth.local exists
  if (command === 'serve' && mode === 'development') {
    const authDev = authDevPlugin()
    if (authDev) {
      plugins.push(authDev)
    }
  }
  return { plugins }
})
