import { existsSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { parseEnv } from 'node:util'
import type { Connect, Plugin } from 'vite'

// Dev only: serves /api/auth/* in-process with the same handler Vercel runs (api/auth.ts).
// Settings come ONLY from the gitignored .env.auth.local, never from .env.local, so a dev server
// can never pick up production secrets by accident. Without that file this plugin does nothing.
const FILE = '.env.auth.local'
const KEYS = [
  'BETTER_AUTH_SECRET',
  'BETTER_AUTH_URL',
  'DATABASE_URL',
  'TURNSTILE_SECRET_KEY',
  'TURNSTILE_SITE_KEY',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GMAIL_USER',
  'GMAIL_APP_PASSWORD',
]

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

export function authDevPlugin(): Plugin | null {
  if (!existsSync(FILE)) {
    return null
  }
  const values = parseEnv(readFileSync(FILE, 'utf8'))
  let host = ''
  try {
    host = new URL(values.DATABASE_URL ?? '').hostname
  } catch {
    host = ''
  }
  const local = host === 'localhost' || host === '127.0.0.1'
  if (!local && values.AUTH_DEV_ALLOW_REMOTE_DB !== '1') {
    throw new Error(
      `${FILE}: DATABASE_URL must point at localhost or 127.0.0.1 (or be missing/invalid, which is refused too). ` +
        'To use a remote database on purpose, add AUTH_DEV_ALLOW_REMOTE_DB=1 to that same file.',
    )
  }
  // Replace, not merge: a variable exported in the shell must not leak into this server.
  for (const key of KEYS) {
    const value = values[key]
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }

  return {
    name: 'auth-dev',
    apply: 'serve',
    configureServer(server) {
      // the public settings the account UI reads (same handler as api/auth-config.ts)
      server.middlewares.use('/api/auth-config', async (_req: Connect.IncomingMessage, res: ServerResponse) => {
        try {
          const mod = await server.ssrLoadModule('/api/auth-config.ts')
          const response: Response = mod.default.fetch(new Request('http://localhost/api/auth-config', { method: _req.method ?? 'GET' }))
          res.statusCode = response.status
          response.headers.forEach((value, name) => res.setHeader(name, value))
          res.end(Buffer.from(await response.arrayBuffer()))
        } catch (error) {
          server.config.logger.error(String(error))
          res.statusCode = 500
          res.end('Auth dev server error')
        }
      })
      server.middlewares.use('/api/auth', async (req: Connect.IncomingMessage, res: ServerResponse) => {
        try {
          const method = req.method ?? 'GET'
          const headers = new Headers()
          for (const [name, value] of Object.entries(req.headers)) {
            if (typeof value === 'string') {
              headers.set(name, value)
            } else if (Array.isArray(value)) {
              headers.set(name, value.join(', '))
            }
          }
          // Vercel sets this itself; here it is the socket address, never a client-supplied value
          headers.set('x-real-ip', req.socket.remoteAddress ?? '')
          let body: Uint8Array | undefined
          if (method !== 'GET' && method !== 'HEAD') {
            body = new Uint8Array(await readBody(req))
          }
          const request = new Request(new URL(req.originalUrl ?? req.url ?? '/', process.env.BETTER_AUTH_URL), {
            method,
            headers,
            body,
          })
          const mod = await server.ssrLoadModule('/api/auth.ts')
          const response: Response = await mod.default.fetch(request)
          res.statusCode = response.status
          response.headers.forEach((value, name) => {
            if (name !== 'set-cookie') {
              res.setHeader(name, value)
            }
          })
          res.setHeader('set-cookie', response.headers.getSetCookie())
          res.end(Buffer.from(await response.arrayBuffer()))
        } catch (error) {
          server.config.logger.error(String(error))
          res.statusCode = 500
          res.end('Auth dev server error')
        }
      })
    },
  }
}
