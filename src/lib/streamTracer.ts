import type { Vec3 } from './flowField'
import type { FlowSampler } from './flowSampler'

export type TraceOptions = {
  /** arc length advanced per point */
  step: number
  maxSteps: number
  bounds: { min: Vec3; max: Vec3 }
}

// points holds count xyz triples and speedRatios count values; the arrays may be longer than count.
export type Streamline = { points: Float32Array; speedRatios: Float32Array; count: number }

const STOP_BELOW = 0.02
// In slow air the step shrinks (down to this fraction), so a line eases into a stagnation point instead of zigzagging.
const SLOWEST_STEP = 0.2

// Follows the flow from a seed with an arc-length step (RK2, midpoint) that is full size in the freestream and shrinks
// in slow air. It stops at the bounds, at maxSteps, in a
// solid cell, or where the flow has all but stopped (a stagnation point), so a line never enters the body. A seed
// outside the bounds or inside a solid gives count 0.
export function traceStreamline(sampler: FlowSampler, seed: Vec3, options: TraceOptions): Streamline {
  const capacity = Math.max(0, options.maxSteps) + 1
  const points = new Float32Array(capacity * 3)
  const speedRatios = new Float32Array(capacity)
  const { min, max } = options.bounds
  const inside = (x: number, y: number, z: number) =>
    x >= min[0] && x <= max[0] && y >= min[1] && y <= max[1] && z >= min[2] && z <= max[2]
  let count = 0
  if (!Number.isFinite(seed[0] + seed[1] + seed[2]) || !inside(seed[0], seed[1], seed[2]) || sampler.isSolid(seed)) {
    return { points, speedRatios, count }
  }

  const v: Vec3 = [0, 0, 0]
  const q: Vec3 = [0, 0, 0]
  let speedHere = 1
  let px = seed[0]
  let py = seed[1]
  let pz = seed[2]
  const record = () => {
    q[0] = px
    q[1] = py
    q[2] = pz
    points[count * 3] = px
    points[count * 3 + 1] = py
    points[count * 3 + 2] = pz
    speedRatios[count] = sampler.speedRatio(q)
    count++
  }
  // unit flow direction at a point, or false where the flow has stopped
  const direction = (x: number, y: number, z: number): boolean => {
    q[0] = x
    q[1] = y
    q[2] = z
    sampler.sample(q, v)
    const m = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    const ratio = sampler.speedRatio(q)
    if (!Number.isFinite(m) || m === 0 || ratio < STOP_BELOW) return false
    speedHere = ratio
    v[0] /= m
    v[1] /= m
    v[2] /= m
    return true
  }

  record()
  for (let n = 0; n < options.maxSteps; n++) {
    if (!direction(px, py, pz)) break
    const step = options.step * Math.min(1, Math.max(SLOWEST_STEP, speedHere))
    const mx = px + (v[0] * step) / 2
    const my = py + (v[1] * step) / 2
    const mz = pz + (v[2] * step) / 2
    if (!direction(mx, my, mz)) break
    const nx = px + v[0] * step
    const ny = py + v[1] * step
    const nz = pz + v[2] * step
    q[0] = nx
    q[1] = ny
    q[2] = nz
    if (!inside(nx, ny, nz) || sampler.isSolid(q)) break
    px = nx
    py = ny
    pz = nz
    record()
  }
  return { points, speedRatios, count }
}
