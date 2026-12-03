import { describe, expect, it } from 'vitest'
import { createFlowSampler } from './flowSampler'
import { solvePotentialFlow } from './potentialSolver'
import { traceStreamline } from './streamTracer'
import type { Vec3 } from './flowField'
import type { VoxelGrid } from './voxelGrid'

const G: VoxelGrid = { nx: 40, ny: 20, nz: 20, cell: 0.5, origin: [-10, 0, -5] }
const N = G.nx * G.ny * G.nz
const at = (i: number, j: number, k: number) => i + G.nx * (j + G.ny * k)
const BOUNDS = { min: [-10, 0, -5] as Vec3, max: [10, 10, 5] as Vec3 }

function samplerFor(velocityOf: (n: number) => Vec3, solid: Uint8Array = new Uint8Array(N)) {
  const v = new Float32Array(N * 3)
  for (let n = 0; n < N; n++) {
    if (solid[n]) continue
    const e = velocityOf(n)
    v[n * 3] = e[0]
    v[n * 3 + 1] = e[1]
    v[n * 3 + 2] = e[2]
  }
  return createFlowSampler(G, solid, v, 1)
}

function cube(): Uint8Array {
  const s = new Uint8Array(N)
  for (let k = 6; k <= 13; k++) {
    for (let j = 6; j <= 13; j++) {
      for (let i = 16; i <= 23; i++) s[at(i, j, k)] = 1
    }
  }
  return s
}

// body occupies x in [-2, 2] (cells 16..23 of 0.5 starting at -10), y and z in [3, 7] and [-2, 2]
const FRONT_X = -2
const BACK_X = 2

let cachedCube: { solid: Uint8Array; sampler: ReturnType<typeof createFlowSampler> } | null = null

function cubeSampler() {
  if (cachedCube) return cachedCube
  const solid = cube()
  const r = solvePotentialFlow({ nx: G.nx, ny: G.ny, nz: G.nz, cell: 1, origin: [0, 0, 0] }, solid, {
    maxIterations: 20000,
    tolerance: 1e-6,
  })
  cachedCube = { solid, sampler: createFlowSampler(G, solid, r.velocity, 1) }
  return cachedCube
}

function pointOf(l: { points: Float32Array }, n: number): Vec3 {
  return [l.points[n * 3]!, l.points[n * 3 + 1]!, l.points[n * 3 + 2]!]
}

describe('traceStreamline, uniform flow', () => {
  const uniform = () => samplerFor(() => [1, 0, 0])
  const opts = { step: 0.1, maxSteps: 1000, bounds: BOUNDS }

  it('runs straight along x to the far bound and includes the start point', () => {
    const sampler = uniform()
    const l = traceStreamline(sampler, [-9.5, 4, 1], opts)
    expect(l.count).toBeGreaterThan(100)
    expect(pointOf(l, 0)).toEqual([-9.5, 4, 1])
    for (let n = 0; n < l.count; n++) {
      const p = pointOf(l, n)
      expect(p[1]).toBeCloseTo(4, 4)
      expect(p[2]).toBeCloseTo(1, 4)
    }
    expect(pointOf(l, l.count - 1)[0]).toBeGreaterThan(10 - 0.25)
    expect(pointOf(l, l.count - 1)[0]).toBeLessThanOrEqual(10)
  })
  it('advances by about one step per point', () => {
    const sampler = uniform()
    const l = traceStreamline(sampler, [-9.5, 4, 1], opts)
    for (let n = 1; n < l.count; n++) {
      expect(pointOf(l, n)[0] - pointOf(l, n - 1)[0]).toBeCloseTo(0.1, 4)
    }
  })
  it('has one speed ratio per point, all about 1', () => {
    const sampler = uniform()
    const l = traceStreamline(sampler, [-9.5, 4, 1], opts)
    expect(l.speedRatios.length).toBeGreaterThanOrEqual(l.count)
    expect(l.points.length).toBeGreaterThanOrEqual(l.count * 3)
    for (let n = 0; n < l.count; n++) expect(l.speedRatios[n]).toBeCloseTo(1, 4)
  })
  it('honours maxSteps (at most the seed plus maxSteps points)', () => {
    const sampler = uniform()
    const l = traceStreamline(sampler, [-9.5, 4, 1], { ...opts, maxSteps: 10 })
    expect(l.count).toBeLessThanOrEqual(11)
    expect(l.count).toBeGreaterThan(1)
  })
  it('returns only the seed, or nothing, for maxSteps of 0', () => {
    const sampler = uniform()
    const l = traceStreamline(sampler, [-9.5, 4, 1], { ...opts, maxSteps: 0 })
    expect(l.count).toBeLessThanOrEqual(1)
  })
  it('keeps every point inside the bounds and returns count 0 for a seed outside them', () => {
    const sampler = uniform()
    const l = traceStreamline(sampler, [9.9, 4, 1], opts)
    for (let n = 0; n < l.count; n++) {
      const p = pointOf(l, n)
      for (let a = 0; a < 3; a++) {
        expect(p[a]).toBeGreaterThanOrEqual(BOUNDS.min[a]!)
        expect(p[a]).toBeLessThanOrEqual(BOUNDS.max[a]!)
      }
    }
    expect(traceStreamline(sampler, [50, 4, 1], opts).count).toBe(0)
  })
  it('stops when the speed ratio falls below 0.02', () => {
    const slow = samplerFor(() => [0.01, 0, 0])
    expect(traceStreamline(slow, [-9.5, 4, 1], opts).count).toBeLessThanOrEqual(1)
  })
  it('is deterministic', () => {
    const sampler = uniform()
    const a = traceStreamline(sampler, [-9.5, 4, 1], opts)
    const b = traceStreamline(sampler, [-9.5, 4, 1], opts)
    expect(a.count).toBe(b.count)
    expect(Array.from(a.points.slice(0, a.count * 3))).toEqual(Array.from(b.points.slice(0, b.count * 3)))
  })
})

describe('traceStreamline, flow around a cube', () => {
  const opts = { step: 0.25, maxSteps: 400, bounds: BOUNDS }

  it('returns count 0 for a seed inside a solid cell', () => {
    const { sampler } = cubeSampler()
    expect(traceStreamline(sampler, [0, 5, 0], opts).count).toBe(0)
  })
  it('passes an off-axis seed around the body without entering it and ends beyond the far face', () => {
    const { solid, sampler } = cubeSampler()
    for (const seed of [[-9.5, 7.75, 0], [-9.5, 2.25, 0.5], [-9.5, 5, 3], [-9.5, 5.2, -2.6]] as Vec3[]) {
      const l = traceStreamline(sampler, seed, opts)
      expect(l.count).toBeGreaterThan(20)
      for (let n = 0; n < l.count; n++) {
        const p = pointOf(l, n)
        expect(p.every(Number.isFinite)).toBe(true)
        expect(sampler.isSolid(p)).toBe(false)
        const i = Math.floor((p[0] - G.origin[0]) / G.cell)
        const j = Math.floor((p[1] - G.origin[1]) / G.cell)
        const k = Math.floor((p[2] - G.origin[2]) / G.cell)
        expect(solid[at(i, j, k)]).toBe(0)
      }
      expect(pointOf(l, l.count - 1)[0]).toBeGreaterThan(BACK_X)
    }
  })
  it('bends away from the body on the way past it', () => {
    const { sampler } = cubeSampler()
    const l = traceStreamline(sampler, [-9.5, 7.75, 0], opts)
    let maxY = 0
    for (let n = 0; n < l.count; n++) maxY = Math.max(maxY, pointOf(l, n)[1])
    expect(maxY).toBeGreaterThan(7.75)
  })
  it('stops near the front face for a seed on the centre axis, without entering the body', () => {
    const { sampler } = cubeSampler()
    const l = traceStreamline(sampler, [-9.5, 4.75, -0.25], opts)
    expect(l.count).toBeGreaterThan(10)
    const last = pointOf(l, l.count - 1)
    expect(last[0]).toBeLessThanOrEqual(FRONT_X)
    expect(last[0]).toBeGreaterThanOrEqual(FRONT_X - 2 * G.cell)
    for (let n = 0; n < l.count; n++) expect(sampler.isSolid(pointOf(l, n))).toBe(false)
  })
  it('records a slower speed ratio near the stagnation point than in the freestream', () => {
    const { sampler } = cubeSampler()
    const l = traceStreamline(sampler, [-9.5, 4.75, -0.25], opts)
    expect(l.speedRatios[0]!).toBeGreaterThan(0.9)
    expect(l.speedRatios[l.count - 1]!).toBeLessThan(0.5)
  })
  it('gives finite values and keeps points in the bounds', () => {
    const { sampler } = cubeSampler()
    const l = traceStreamline(sampler, [-9.5, 7.75, 1], opts)
    for (let n = 0; n < l.count; n++) {
      expect(l.speedRatios[n]!).toBeGreaterThanOrEqual(0)
      expect(Number.isFinite(l.speedRatios[n]!)).toBe(true)
      const p = pointOf(l, n)
      for (let a = 0; a < 3; a++) {
        expect(p[a]).toBeGreaterThanOrEqual(BOUNDS.min[a]!)
        expect(p[a]).toBeLessThanOrEqual(BOUNDS.max[a]!)
      }
    }
  })
  it('is deterministic', () => {
    const { sampler } = cubeSampler()
    const a = traceStreamline(sampler, [-9.5, 7.75, 0], opts)
    const b = traceStreamline(sampler, [-9.5, 7.75, 0], opts)
    expect(a.count).toBe(b.count)
    expect(Array.from(a.points.slice(0, a.count * 3))).toEqual(Array.from(b.points.slice(0, b.count * 3)))
  })
})
