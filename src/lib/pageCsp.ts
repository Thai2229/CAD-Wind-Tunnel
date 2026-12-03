const CLOUDFLARE = 'https://challenges.cloudflare.com'

// The page's content security policy. Cloudflare is allowed only for the Turnstile script and its frame;
// nothing else outside our own origin, no inline scripts and no eval.
export function buildPageCsp(): string {
  return [
    "default-src 'self'",
    `script-src 'self' ${CLOUDFLARE}`,
    `frame-src ${CLOUDFLARE}`,
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    "connect-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join('; ')
}
