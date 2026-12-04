const CLOUDFLARE = 'https://challenges.cloudflare.com'
// The two model buckets (virtual-hosted style). The browser sends and fetches model files straight from S3
// with signed links. Bucket names are not secret. Keep this list exact: no wildcard, no other bucket.
export const MODEL_BUCKET_ORIGINS = ['https://cad-wind-tunnel-prod.s3.us-east-2.amazonaws.com', 'https://cad-wind-tunnel-staging.s3.us-east-2.amazonaws.com']

// The page's content security policy. Cloudflare is allowed only for the Turnstile script and its frame;
// the two model buckets are allowed in connect-src only; nothing else outside our own origin, no inline scripts and no eval.
export function buildPageCsp(): string {
  return [
    "default-src 'self'",
    `script-src 'self' ${CLOUDFLARE}`,
    `frame-src ${CLOUDFLARE}`,
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    `connect-src 'self' data: blob: ${MODEL_BUCKET_ORIGINS.join(' ')}`,
    "worker-src 'self' blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join('; ')
}
