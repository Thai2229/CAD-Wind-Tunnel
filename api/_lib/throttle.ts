import type { Pool } from 'pg'

// One statement, so concurrent requests cannot lose a count: the row is created, or its window
// is restarted once it has expired, or its count goes up. true means the call is within max.
export async function consume(pool: Pool, key: string, max: number, windowSec: number): Promise<boolean> {
  return (await consumeCount(pool, key, max, windowSec)).allowed
}

// Same as consume, also returning the count after this call.
export async function consumeCount(pool: Pool, key: string, max: number, windowSec: number): Promise<{ allowed: boolean; count: number }> {
  const result = await pool.query(
    `insert into "authThrottle" ("key", "count", "windowStart") values ($1, 1, now())
     on conflict ("key") do update set
       "count" = case when "authThrottle"."windowStart" <= now() - make_interval(secs => $2::double precision)
                      then 1 else "authThrottle"."count" + 1 end,
       "windowStart" = case when "authThrottle"."windowStart" <= now() - make_interval(secs => $2::double precision)
                            then now() else "authThrottle"."windowStart" end
     returning "count"`,
    [key, windowSec],
  )
  const count = Number(result.rows[0].count)
  return { allowed: count <= max, count }
}

// Reads the current count without adding to it (0 when there is no live window).
export async function peek(pool: Pool, key: string, windowSec: number): Promise<number> {
  const result = await pool.query(
    `select "count" from "authThrottle" where "key" = $1 and "windowStart" > now() - make_interval(secs => $2::double precision)`,
    [key, windowSec],
  )
  if (result.rows.length === 0) {
    return 0
  }
  return Number(result.rows[0].count)
}
