import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { createPresignedPost, type PresignedPostOptions } from '@aws-sdk/s3-presigned-post'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { Pool } from 'pg'
import { getAuth } from './_lib/auth.js'
import { isProductionRuntime, readAuthEnv } from './_lib/authEnv.js'
import { createModelsHandler } from './_lib/modelsHandler.js'
import { bindStore } from './_lib/modelsStore.js'
import type { S3Port } from './_lib/presign.js'
import { getS3Credentials, readS3Env } from './_lib/s3Env.js'
import { consume } from './_lib/throttle.js'

// Per user and action: max calls in the window (seconds). Counts live in the database, so they hold across instances.
const LIMITS: Record<string, { max: number; windowSec: number }> = {
  list: { max: 120, windowSec: 60 },
  download: { max: 60, windowSec: 60 },
  create: { max: 20, windowSec: 3600 },
  complete: { max: 40, windowSec: 3600 },
  update: { max: 60, windowSec: 3600 },
  delete: { max: 40, windowSec: 3600 },
}

function makeS3(bucket: string, region: string, credentials: { accessKeyId: string; secretAccessKey: string }): S3Port {
  const client = new S3Client({ region, credentials })
  return {
    async presignPost({ key, fields, conditions, expiresSec }) {
      return createPresignedPost(client, { Bucket: bucket, Key: key, Fields: fields, Conditions: conditions as PresignedPostOptions['Conditions'], Expires: expiresSec })
    },
    presignGet({ key, expiresSec, responseContentDisposition }) {
      const command = new GetObjectCommand({ Bucket: bucket, Key: key, ResponseContentDisposition: responseContentDisposition })
      return getSignedUrl(client, command, { expiresIn: expiresSec })
    },
    async head(key) {
      try {
        const found = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
        return { sizeBytes: found.ContentLength ?? -1, contentType: found.ContentType }
      } catch (error) {
        if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) {
          return null
        }
        throw error
      }
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
    },
  }
}

function build() {
  const result = readAuthEnv(process.env, isProductionRuntime(process.env))
  if (!result.ok) {
    throw new Error('Auth is misconfigured: ' + result.errors.join('; '))
  }
  // Kept small: this function only runs a handful of short queries per request.
  const pool = new Pool({ connectionString: result.config.databaseUrl, max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 5000 })
  // Never log the error object itself: it can carry the connection string.
  pool.on('error', (error) => console.error('models db pool error', error.message))

  let s3: S3Port | null = null
  const env = readS3Env()
  const credentials = getS3Credentials()
  if (env.enabled && credentials) {
    s3 = makeS3(env.bucket, env.region, credentials)
  } else if (!env.enabled) {
    console.warn('Saved models are off, missing S3 settings: ' + env.missing.join(', '))
  }

  return createModelsHandler({
    baseUrl: result.config.baseUrl,
    async getUserId(request) {
      const session = await getAuth().api.getSession({ headers: request.headers })
      if (!session) {
        return null
      }
      return session.user.id
    },
    store: bindStore(pool),
    s3,
    async allow(userId, action) {
      const limit = LIMITS[action]
      if (!limit) {
        return false
      }
      return consume(pool, `models:${action}:${userId}`, limit.max, limit.windowSec)
    },
  })
}

// Kept on globalThis so the dev server, which reloads this module, does not open a new pool each time.
const holder = globalThis as { __cadModels?: (request: Request) => Promise<Response> }

// One function for every /api/models/* path. vercel.json rewrites them to /api/models?__p=<path>.
export default {
  async fetch(request: Request): Promise<Response> {
    if (!holder.__cadModels) {
      holder.__cadModels = build()
    }
    return holder.__cadModels(request)
  },
}
