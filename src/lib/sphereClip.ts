// Trims a streamline to the sphere room. A line is a run of xyz points (and optionally one value per point, such as a
// speed ratio). Only the first run inside the sphere is kept, and its ends are moved onto the surface by interpolation,
// so the line meets the sphere exactly and the values stay aligned with the points.

export type ClippedLine = { points: Float32Array; values: Float32Array; count: number }

// Parameter interval [t0, t1] (within 0..1) where the segment a + t (b - a) is inside the ball of this radius, or null.
function insideInterval(
  ax: number, ay: number, az: number, bx: number, by: number, bz: number, radius: number,
): [number, number] | null {
  const dx = bx - ax
  const dy = by - ay
  const dz = bz - az
  const a = dx * dx + dy * dy + dz * dz
  const c = ax * ax + ay * ay + az * az - radius * radius
  if (a === 0) {
    if (c <= 0) return [0, 1]
    return null
  }
  const b = ax * dx + ay * dy + az * dz
  const disc = b * b - a * c
  if (disc < 0) return null
  const root = Math.sqrt(disc)
  const t0 = Math.max(0, (-b - root) / a)
  const t1 = Math.min(1, (-b + root) / a)
  if (t0 > t1) return null
  return [t0, t1]
}

// Like clipPolylineToSphere, and carries one value per point along (interpolated at a moved end).
export function clipLineToSphere(points: Float32Array, values: Float32Array, count: number, radius: number): ClippedLine {
  const outPoints: number[] = []
  const outValues: number[] = []
  const push = (x: number, y: number, z: number, v: number) => {
    const n = outPoints.length
    // a point exactly on the surface can be produced twice (a vertex and an exit at t = 0): keep one
    if (n >= 3 && outPoints[n - 3] === x && outPoints[n - 2] === y && outPoints[n - 1] === z) return
    outPoints.push(x, y, z)
    outValues.push(v)
  }
  const finite = (i: number) => Number.isFinite(points[i * 3]! + points[i * 3 + 1]! + points[i * 3 + 2]!)
  const done = (): ClippedLine => ({
    points: Float32Array.from(outPoints),
    values: Float32Array.from(outValues),
    count: outValues.length,
  })

  if (count === 1) {
    if (finite(0) && Math.hypot(points[0]!, points[1]!, points[2]!) <= radius) push(points[0]!, points[1]!, points[2]!, values[0]!)
    return done()
  }
  let started = false
  for (let i = 0; i + 1 < count; i++) {
    if (!finite(i) || !finite(i + 1)) {
      if (started) break
      continue
    }
    const ax = points[i * 3]!
    const ay = points[i * 3 + 1]!
    const az = points[i * 3 + 2]!
    const bx = points[(i + 1) * 3]!
    const by = points[(i + 1) * 3 + 1]!
    const bz = points[(i + 1) * 3 + 2]!
    const interval = insideInterval(ax, ay, az, bx, by, bz, radius)
    if (!interval) {
      if (started) break
      continue
    }
    const [t0, t1] = interval
    const va = values[i]!
    const vb = values[i + 1]!
    if (!started) {
      started = true
      if (t0 === 0) push(ax, ay, az, va)
      else push(ax + (bx - ax) * t0, ay + (by - ay) * t0, az + (bz - az) * t0, va + (vb - va) * t0)
    }
    if (t1 < 1) {
      push(ax + (bx - ax) * t1, ay + (by - ay) * t1, az + (bz - az) * t1, va + (vb - va) * t1)
      break
    }
    push(bx, by, bz, vb)
  }
  return done()
}

export function clipPolylineToSphere(
  points: Float32Array,
  count: number,
  radius: number,
): { points: Float32Array; count: number } {
  const clipped = clipLineToSphere(points, new Float32Array(Math.max(count, 1)), count, radius)
  return { points: clipped.points, count: clipped.count }
}
