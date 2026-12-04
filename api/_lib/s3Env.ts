// Vercel reserves the AWS_ names, so storage uses S3_ names. Messages name variables, never values.
type Env = Record<string, string | undefined>

const NAMES = ['S3_BUCKET', 'S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY']
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/
const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/

function clean(value: string | undefined): string {
  if (value === undefined) {
    return ''
  }
  return value.trim()
}

export function readS3Env(env: Env = process.env): { enabled: true; bucket: string; region: string } | { enabled: false; missing: string[] } {
  const missing = NAMES.filter((name) => clean(env[name]) === '')
  const bucket = clean(env.S3_BUCKET)
  const region = clean(env.S3_REGION)
  if (bucket !== '' && !BUCKET.test(bucket)) {
    missing.push('S3_BUCKET')
  }
  if (region !== '' && !REGION.test(region)) {
    missing.push('S3_REGION')
  }
  if (missing.length > 0) {
    return { enabled: false, missing }
  }
  return { enabled: true, bucket, region }
}

// null unless all four settings are usable, so storage is never half configured.
export function getS3Credentials(env: Env = process.env): { accessKeyId: string; secretAccessKey: string } | null {
  if (!readS3Env(env).enabled) {
    return null
  }
  return { accessKeyId: clean(env.S3_ACCESS_KEY_ID), secretAccessKey: clean(env.S3_SECRET_ACCESS_KEY) }
}
