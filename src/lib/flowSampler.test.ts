import { describe, expect, it } from 'vitest'
import { createFlowSampler } from './flowSampler'
import type { Vec3 } from './flowField'
import type { VoxelGrid } from './voxelGrid'

const g: VoxelGrid = { nx: 10, ny: 8, nz: 6, cell: 0.5, origin: [0, 0, 0] }
const N = g.nx * g.ny * g.nz
const idx = (i: number, j: number, k: number) => i + g.nx * (j + g.ny * k)
const centre = (i: number, j: number, k: number): Vec3 => [(i + 0.5) * g.cell, (j + 0.5) * g.cell, (k + 0.5) * g.cell]

// deterministic pseudo-random numbers in [0, 1)
function rnd(n: number) {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

function field(fn: (p: Vec3) => Vec3, solid: Uint8Array = new Uint8Array(N)): Float32Array {
  const v = new Float32Array(N * 3)
  for (let k = 0; k < g.nz; k++) {
    for (let j = 0; j < g.ny; j++) {
      for (let i = 0; i < g.nx; i++) {
        const n = idx(i, j, k)
        if (solid[n]) continue
        const val = fn(centre(i, j, k))
        v[n * 3] = val[0]
        v[n * 3 + 1] = val[1]
        v[n * 3 + 2] = val[2]
      }
    }
  }
  return v
}

function interiorPoint(n: number): Vec3 {
  // inside the hull of the cell centres
  return [
    0.25 + rnd(n) * (g.nx * g.cell - 0.5),
    0.25 + rnd(n + 1000) * (g.ny * g.cell - 0.5),
    0.25 + rnd(n + 2000) * (g.nz * g.cell - 0.5),
  ]
}

describe('createFlowSampler', () => {
  it('reproduces a uniform field at random points', () => {
    const s = createFlowSampler(g, new Uint8Array(N), field(() => [2, 0.5, -0.25]), 2)
    for (let n = 0; n < 50; n++) {
      const v = s.sample(interiorPoint(n), [0, 0, 0])
      expect(v[0]).toBeCloseTo(2, 5)
      expect(v[1]).toBeCloseTo(0.5, 5)
      expect(v[2]).toBeCloseTo(-0.25, 5)
    }
  })
  it('reproduces a linear field exactly in the interior', () => {
    const lin = (p: Vec3): Vec3 => [1 + 0.1 * p[0] + 0.2 * p[1] - 0.05 * p[2], 0.3 * p[1] - 0.1 * p[0], 0.02 * p[2] + 0.4]
    const s = createFlowSampler(g, new Uint8Array(N), field(lin), 1)
    for (let n = 0; n < 50; n++) {
      const p = interiorPoint(n)
      const v = s.sample(p, [0, 0, 0])
      const e = lin(p)
      expect(v[0]).toBeCloseTo(e[0], 4)
      expect(v[1]).toBeCloseTo(e[1], 4)
      expect(v[2]).toBeCloseTo(e[2], 4)
    }
  })
  it('writes into out and returns the same array', () => {
    const s = createFlowSampler(g, new Uint8Array(N), field(() => [1, 0, 0]), 1)
    const out: Vec3 = [9, 9, 9]
    expect(s.sample(centre(3, 3, 3), out)).toBe(out)
    expect(out).toEqual([1, 0, 0])
    const outside: Vec3 = [9, 9, 9]
    expect(s.sample([-5, 0, 0], outside)).toBe(outside)
  })
  it('returns the freestream outside the grid', () => {
    const s = createFlowSampler(g, new Uint8Array(N), field(() => [7, 7, 7]), 2.5)
    for (const p of [[-1, 1, 1], [6, 1, 1], [1, -0.1, 1], [1, 4.5, 1], [1, 1, -2], [1, 1, 3.5], [100, 100, 100]] as Vec3[]) {
      expect(s.sample(p, [0, 0, 0])).toEqual([2.5, 0, 0])
    }
  })
  it('returns zero inside solid cells', () => {
    const solid = new Uint8Array(N)
    solid[idx(4, 3, 2)] = 1
    solid[idx(5, 3, 2)] = 1
    const s = createFlowSampler(g, solid, field(() => [1, 0, 0], solid), 1)
    expect(s.sample(centre(4, 3, 2), [9, 9, 9])).toEqual([0, 0, 0])
    expect(s.sample([2.4, 1.9, 1.4], [9, 9, 9])).toEqual([0, 0, 0])
  })
  it('uses only fluid neighbours, renormalised: a solid wall does not drag the sample towards zero', () => {
    const solid = new Uint8Array(N)
    solid[idx(5, 3, 2)] = 1
    const s = createFlowSampler(g, solid, field(() => [1, 0, 0], solid), 1)
    // halfway between a fluid centre and the solid centre, but still in the fluid cell
    const p: Vec3 = [centre(4, 3, 2)[0] + 0.2, centre(4, 3, 2)[1], centre(4, 3, 2)[2]]
    const v = s.sample(p, [0, 0, 0])
    expect(v[0]).toBeCloseTo(1, 5)
    expect(v[1]).toBeCloseTo(0, 5)
  })
  it('never leaks garbage stored in solid cells and never exceeds the fastest fluid neighbour', () => {
    const solid = new Uint8Array(N)
    for (let k = 1; k < 4; k++) {
      for (let j = 2; j < 5; j++) {
        for (let i = 4; i < 7; i++) solid[idx(i, j, k)] = 1
      }
    }
    const vel = field((p) => [1 + 0.5 * Math.sin(p[0]), 0.2 * Math.cos(p[1]), 0.1], solid)
    let maxFluid = 0
    for (let n = 0; n < N; n++) {
      if (solid[n]) {
        vel[n * 3] = 99
        vel[n * 3 + 1] = 99
        vel[n * 3 + 2] = 99
        continue
      }
      maxFluid = Math.max(maxFluid, Math.hypot(vel[n * 3]!, vel[n * 3 + 1]!, vel[n * 3 + 2]!))
    }
    const s = createFlowSampler(g, solid, vel, 1)
    for (let n = 0; n < 400; n++) {
      const p = interiorPoint(n)
      const v = s.sample(p, [0, 0, 0])
      expect(v.every(Number.isFinite)).toBe(true)
      expect(Math.hypot(...v)).toBeLessThanOrEqual(maxFluid + 1e-6)
    }
  })
  it('isSolid agrees with the grid and is false outside it', () => {
    const solid = new Uint8Array(N)
    for (let n = 0; n < N; n++) solid[n] = rnd(n) > 0.7 ? 1 : 0
    const s = createFlowSampler(g, solid, field(() => [1, 0, 0], solid), 1)
    for (let k = 0; k < g.nz; k++) {
      for (let j = 0; j < g.ny; j++) {
        for (let i = 0; i < g.nx; i++) expect(s.isSolid(centre(i, j, k))).toBe(solid[idx(i, j, k)] === 1)
      }
    }
    expect(s.isSolid([-1, 1, 1])).toBe(false)
    expect(s.isSolid([1, 1, 99])).toBe(false)
  })
  it('speedRatio is the sampled speed divided by the freestream', () => {
    const s = createFlowSampler(g, new Uint8Array(N), field(() => [3, 4, 0]), 2)
    expect(s.speedRatio(centre(4, 4, 3))).toBeCloseTo(2.5, 5)
    const out: Vec3 = [0, 0, 0]
    for (let n = 0; n < 20; n++) {
      const p = interiorPoint(n)
      expect(s.speedRatio(p)).toBeCloseTo(Math.hypot(...s.sample(p, out)) / 2, 6)
    }
    expect(s.speedRatio([-3, 0, 0])).toBeCloseTo(1, 9)
  })
})
