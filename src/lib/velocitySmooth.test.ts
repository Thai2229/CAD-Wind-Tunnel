import { describe, expect, it } from 'vitest'
import { smoothVelocity } from './velocitySmooth'
import type { VoxelGrid } from './voxelGrid'

const G: VoxelGrid = { nx: 12, ny: 8, nz: 8, cell: 1, origin: [0, 0, 0] }
const N = G.nx * G.ny * G.nz
const at = (i: number, j: number, k: number) => i + G.nx * (j + G.ny * k)

function uniform(vx: number, solid: Uint8Array): Float32Array {
  const v = new Float32Array(N * 3)
  for (let n = 0; n < N; n++) if (!solid[n]) v[n * 3] = vx
  return v
}

describe('smoothVelocity', () => {
  it('leaves a uniform field uniform, also next to a solid block and the walls', () => {
    const solid = new Uint8Array(N)
    for (let k = 3; k < 5; k++) for (let j = 3; j < 5; j++) for (let i = 5; i < 8; i++) solid[at(i, j, k)] = 1
    const out = smoothVelocity(G, solid, uniform(2, solid), 3)
    for (let n = 0; n < N; n++) {
      if (solid[n]) continue
      expect(out[n * 3]).toBeCloseTo(2, 5)
      expect(out[n * 3 + 1]).toBeCloseTo(0, 6)
      expect(out[n * 3 + 2]).toBeCloseTo(0, 6)
    }
  })
  it('keeps solid cells exactly zero and never lets solid values leak into the fluid', () => {
    const solid = new Uint8Array(N)
    solid[at(6, 4, 4)] = 1
    const v = uniform(1, solid)
    v[at(6, 4, 4) * 3] = 999
    const out = smoothVelocity(G, solid, v, 2)
    expect(out[at(6, 4, 4) * 3]).toBe(0)
    expect(out[at(6, 4, 4) * 3 + 1]).toBe(0)
    for (let n = 0; n < N; n++) if (!solid[n]) expect(out[n * 3]).toBeCloseTo(1, 5)
  })
  it('softens a sharp step: neighbouring cells end up closer together', () => {
    const solid = new Uint8Array(N)
    const v = new Float32Array(N * 3)
    for (let k = 0; k < G.nz; k++) for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) v[at(i, j, k) * 3 + 1] = i < 6 ? 0 : 1
    const before = Math.abs(v[at(6, 4, 4) * 3 + 1]! - v[at(5, 4, 4) * 3 + 1]!)
    const out = smoothVelocity(G, solid, v, 2)
    const after = Math.abs(out[at(6, 4, 4) * 3 + 1]! - out[at(5, 4, 4) * 3 + 1]!)
    expect(after).toBeLessThan(before * 0.6)
    expect(after).toBeGreaterThan(0)
  })
  it('does not create values outside the range of the input', () => {
    const solid = new Uint8Array(N)
    const v = new Float32Array(N * 3)
    for (let n = 0; n < N * 3; n++) v[n] = Math.sin(n * 1.7)
    const out = smoothVelocity(G, solid, v, 3)
    const lo = Math.min(...v)
    const hi = Math.max(...v)
    for (const x of out) {
      expect(x).toBeGreaterThanOrEqual(lo - 1e-6)
      expect(x).toBeLessThanOrEqual(hi + 1e-6)
    }
  })
  it('returns the input values for zero passes, as a new array, and does not modify the input', () => {
    const solid = new Uint8Array(N)
    const v = uniform(3, solid)
    const copy = Array.from(v)
    const out = smoothVelocity(G, solid, v, 0)
    expect(out).not.toBe(v)
    expect(Array.from(out)).toEqual(copy)
    smoothVelocity(G, solid, v, 2)
    expect(Array.from(v)).toEqual(copy)
  })
  it('is deterministic and keeps the length', () => {
    const solid = new Uint8Array(N)
    solid[at(3, 3, 3)] = 1
    const v = uniform(1, solid)
    v[at(2, 3, 3) * 3 + 1] = 0.5
    const a = smoothVelocity(G, solid, v, 2)
    const b = smoothVelocity(G, solid, v, 2)
    expect(a.length).toBe(N * 3)
    expect(Array.from(a)).toEqual(Array.from(b))
  })
})
