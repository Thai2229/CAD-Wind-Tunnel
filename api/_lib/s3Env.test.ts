import { describe, expect, it } from 'vitest'
import { getS3Credentials, readS3Env } from './s3Env'

const KEY_ID = 'AKIA-TEST-KEYID-1234'
const SECRET = 'S3-SECRET-VALUE-do-not-echo'
const full = {
  S3_BUCKET: 'cad-wind-tunnel-test',
  S3_REGION: 'eu-west-1',
  S3_ACCESS_KEY_ID: KEY_ID,
  S3_SECRET_ACCESS_KEY: SECRET,
}

describe('readS3Env', () => {
  it('is enabled with the bucket and region when all four are set', () => {
    expect(readS3Env(full)).toEqual({ enabled: true, bucket: 'cad-wind-tunnel-test', region: 'eu-west-1' })
  })

  it('never carries the credentials in the enabled result', () => {
    const text = JSON.stringify(readS3Env(full))
    expect(text).not.toContain(KEY_ID)
    expect(text).not.toContain(SECRET)
  })

  it('is disabled (not a throw) when nothing is set', () => {
    const r = readS3Env({})
    expect(r.enabled).toBe(false)
  })

  it.each(['S3_BUCKET', 'S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'])('is disabled when only %s is missing', (name) => {
    const env: Record<string, string | undefined> = { ...full }
    delete env[name]
    const r = readS3Env(env)
    expect(r.enabled).toBe(false)
    if (!r.enabled) {
      expect(r.missing).toEqual([name])
    }
  })

  it('treats blank and whitespace-only values as missing', () => {
    const r = readS3Env({ ...full, S3_REGION: '   ', S3_BUCKET: '' })
    expect(r.enabled).toBe(false)
    if (!r.enabled) {
      expect([...r.missing].sort()).toEqual(['S3_BUCKET', 'S3_REGION'])
    }
  })

  it('names variables but never echoes a value when incomplete', () => {
    const r = readS3Env({ S3_ACCESS_KEY_ID: KEY_ID, S3_BUCKET: 'bucket-name-xyz' })
    const text = JSON.stringify(r)
    expect(r.enabled).toBe(false)
    expect(text).not.toContain(KEY_ID)
    expect(text).not.toContain('bucket-name-xyz')
    expect(text).toContain('S3_SECRET_ACCESS_KEY')
  })

  it('rejects a malformed region or bucket name as disabled', () => {
    expect(readS3Env({ ...full, S3_REGION: 'eu west 1' }).enabled).toBe(false)
    expect(readS3Env({ ...full, S3_BUCKET: 'a/b' }).enabled).toBe(false)
  })
})

describe('getS3Credentials', () => {
  it('returns the key pair when set', () => {
    expect(getS3Credentials(full)).toEqual({ accessKeyId: KEY_ID, secretAccessKey: SECRET })
  })

  it('returns null when either half is missing or blank', () => {
    expect(getS3Credentials({ ...full, S3_SECRET_ACCESS_KEY: undefined })).toBeNull()
    expect(getS3Credentials({ ...full, S3_ACCESS_KEY_ID: ' ' })).toBeNull()
    expect(getS3Credentials({})).toBeNull()
  })

  it('returns null when storage as a whole is incomplete, so no half-configured use', () => {
    expect(getS3Credentials({ ...full, S3_BUCKET: undefined })).toBeNull()
  })

  it('reads process.env when no argument is given', () => {
    const before = { ...process.env }
    try {
      Object.assign(process.env, full)
      expect(getS3Credentials()).toEqual({ accessKeyId: KEY_ID, secretAccessKey: SECRET })
    } finally {
      for (const name of Object.keys(full)) {
        if (before[name] === undefined) {
          delete process.env[name]
        } else {
          process.env[name] = before[name]
        }
      }
    }
  })
})
