import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

import { buildPageCsp } from './src/lib/pageCsp.ts'
import { authDevPlugin } from './vite.authDev.ts'

// No 'unsafe-eval' here: occt-import-js needs it, so it runs in a worker whose script gets its own looser CSP header (see vercel.json).
// Build only: the dev server needs inline scripts and ws: for HMR.
const csp: Plugin = {
  name: 'csp-meta',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: buildPageCsp() }, injectTo: 'head-prepend' },
  ],
}

// https://vite.dev/config/
export default defineConfig(({ mode, command }) => {
  const plugins = [react(), csp]
  // Only for `npm run dev` (not build, not vitest), and only if .env.auth.local exists
  if (command === 'serve' && mode === 'development') {
    const authDev = authDevPlugin()
    if (authDev) {
      plugins.push(authDev)
    }
  }
  return { plugins }
})
