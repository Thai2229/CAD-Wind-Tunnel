import { describe, expect, it } from 'vitest'
import { solvePotentialFlow } from './potentialSolver'
import type { VoxelGrid } from './voxelGrid'

function grid(nx: number, ny: number, nz: number): VoxelGrid {
  return { nx, ny, nz, cell: 1, origin: [0, 0, 0] }
}
const at = (g: VoxelGrid, i: number, j: number, k: number) => i + g.nx * (j + g.ny * k)

function boxBody(g: VoxelGrid, i0: number, i1: number, j0: number, j1: number, k0: number, k1: number): Uint8Array {
  const s = new Uint8Array(g.nx * g.ny * g.nz)
  for (let k = k0; k <= k1; k++) {
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) s[at(g, i, j, k)] = 1
    }
  }
  return s
}

function speed(v: Float32Array, n: number) {
  return Math.hypot(v[n * 3]!, v[n * 3 + 1]!, v[n * 3 + 2]!)
}

// 40 x 20 x 20 cells with an 8 cell cube in the middle (blockage 16 percent)
const G = grid(40, 20, 20)
const CUBE = boxBody(G, 16, 23, 6, 13, 6, 13)
const OPTS = { maxIterations: 20000, tolerance: 1e-6 }

describe('solvePotentialFlow, empty tunnel', () => {
  const g = grid(20, 10, 10)
  let cached: ReturnType<typeof solvePotentialFlow> | null = null
  const run = () => {
    cached = cached ?? solvePotentialFlow(g, new Uint8Array(g.nx * g.ny * g.nz), { maxIterations: 500 })
    return cached
  }

  it('is uniform flow along +x', () => {
    const r = run()
    expect(r.velocity.length).toBe(g.nx * g.ny * g.nz * 3)
    for (let n = 0; n < g.nx * g.ny * g.nz; n++) {
      expect(Math.abs(r.velocity[n * 3]! - 1)).toBeLessThan(1e-5)
      expect(Math.abs(r.velocity[n * 3 + 1]!)).toBeLessThan(1e-5)
      expect(Math.abs(r.velocity[n * 3 + 2]!)).toBeLessThan(1e-5)
    }
  })
  it('converges in a few iterations', () => {
    const r = run()
    expect(r.converged).toBe(true)
    expect(r.iterations).toBeLessThanOrEqual(50)
    expect(r.residual).toBeGreaterThanOrEqual(0)
    expect(Number.isFinite(r.residual)).toBe(true)
  })
  it('scales with the freestream option', () => {
    const r2 = solvePotentialFlow(g, new Uint8Array(g.nx * g.ny * g.nz), { freestream: 2.5, maxIterations: 500 })
    for (let n = 0; n < g.nx * g.ny * g.nz; n++) expect(Math.abs(r2.velocity[n * 3]! - 2.5)).toBeLessThan(1e-4)
  })
})

describe('solvePotentialFlow, cube in a tunnel', () => {
  let cached: ReturnType<typeof solvePotentialFlow> | null = null
  const run = () => {
    cached = cached ?? solvePotentialFlow(G, CUBE, OPTS)
    return cached
  }
  const N = G.nx * G.ny * G.nz

  it('converges below the tolerance', () => {
    const r = run()
    expect(r.converged).toBe(true)
    expect(r.residual).toBeLessThan(1e-6)
    expect(r.iterations).toBeLessThanOrEqual(OPTS.maxIterations)
  })
  it('has exactly zero velocity in solid cells and finite values everywhere', () => {
    const r = run()
    expect(r.velocity.length).toBe(N * 3)
    for (let n = 0; n < N; n++) {
      if (CUBE[n]) {
        expect(r.velocity[n * 3]).toBe(0)
        expect(r.velocity[n * 3 + 1]).toBe(0)
        expect(r.velocity[n * 3 + 2]).toBe(0)
      }
    }
    for (const v of r.velocity) expect(Number.isFinite(v)).toBe(true)
  })
  it('conserves mass away from walls and the body (staggered face flux, 5 percent of U per cell)', () => {
    const r = run()
    const face = (n: number, m: number, axis: number) => 0.5 * (r.velocity[n * 3 + axis]! + r.velocity[m * 3 + axis]!)
    let checked = 0
    for (let k = 3; k < G.nz - 3; k++) {
      for (let j = 3; j < G.ny - 3; j++) {
        for (let i = 3; i < G.nx - 3; i++) {
          let nearSolid = false
          for (let dk = -2; dk <= 2; dk++) {
            for (let dj = -2; dj <= 2; dj++) {
              for (let di = -2; di <= 2; di++) {
                if (CUBE[at(G, i + di, j + dj, k + dk)]) nearSolid = true
              }
            }
          }
          if (nearSolid) continue
          const c = at(G, i, j, k)
          const div =
            face(c, at(G, i + 1, j, k), 0) - face(at(G, i - 1, j, k), c, 0) +
            face(c, at(G, i, j + 1, k), 1) - face(at(G, i, j - 1, k), c, 1) +
            face(c, at(G, i, j, k + 1), 2) - face(at(G, i, j, k - 1), c, 2)
          expect(Math.abs(div)).toBeLessThan(0.05)
          checked++
        }
      }
    }
    expect(checked).toBeGreaterThan(1000)
  })
  it('does not push flow through the body: cells over the top face have only a small vertical velocity', () => {
    const r = run()
    for (let i = 17; i <= 22; i++) {
      for (let k = 8; k <= 11; k++) {
        expect(Math.abs(r.velocity[at(G, i, 14, k) * 3 + 1]!)).toBeLessThan(0.1)
        expect(Math.abs(r.velocity[at(G, i, 5, k) * 3 + 1]!)).toBeLessThan(0.1)
      }
    }
    for (let i = 17; i <= 22; i++) {
      for (let j = 8; j <= 11; j++) {
        expect(Math.abs(r.velocity[at(G, i, j, 14) * 3 + 2]!)).toBeLessThan(0.1)
        expect(Math.abs(r.velocity[at(G, i, j, 5) * 3 + 2]!)).toBeLessThan(0.1)
      }
    }
  })
  it('does not push flow through the tunnel walls: wall cells have only a small normal velocity', () => {
    const r = run()
    for (let i = 4; i < G.nx - 4; i++) {
      for (let k = 2; k < G.nz - 2; k++) {
        expect(Math.abs(r.velocity[at(G, i, 0, k) * 3 + 1]!)).toBeLessThan(0.1)
        expect(Math.abs(r.velocity[at(G, i, G.ny - 1, k) * 3 + 1]!)).toBeLessThan(0.1)
      }
    }
  })
  it('is symmetric: vx mirrors in y and z, vy and vz are antisymmetric', () => {
    const r = run()
    for (let k = 0; k < G.nz; k++) {
      for (let j = 0; j < G.ny; j++) {
        for (let i = 0; i < G.nx; i++) {
          const a = at(G, i, j, k)
          if (CUBE[a]) continue
          const my = at(G, i, G.ny - 1 - j, k)
          const mz = at(G, i, j, G.nz - 1 - k)
          expect(Math.abs(r.velocity[a * 3]! - r.velocity[my * 3]!)).toBeLessThan(0.02)
          expect(Math.abs(r.velocity[a * 3]! - r.velocity[mz * 3]!)).toBeLessThan(0.02)
          expect(Math.abs(r.velocity[a * 3 + 1]! + r.velocity[my * 3 + 1]!)).toBeLessThan(0.02)
          expect(Math.abs(r.velocity[a * 3 + 2]! + r.velocity[mz * 3 + 2]!)).toBeLessThan(0.02)
        }
      }
    }
  })
  it('has a stagnation region just upstream of the front face centre', () => {
    const r = run()
    expect(speed(r.velocity, at(G, 15, 9, 9))).toBeLessThan(0.4)
    expect(speed(r.velocity, at(G, 15, 10, 10))).toBeLessThan(0.4)
  })
  it('accelerates beside the body at mid height', () => {
    const r = run()
    expect(speed(r.velocity, at(G, 20, 9, 5))).toBeGreaterThan(1.05)
    expect(speed(r.velocity, at(G, 20, 9, 14))).toBeGreaterThan(1.05)
  })
  it('is close to the freestream in the first and last two slabs', () => {
    const r = run()
    for (let k = 0; k < G.nz; k++) {
      for (let j = 0; j < G.ny; j++) {
        for (const i of [0, 1, G.nx - 2, G.nx - 1]) {
          // the end planes are held at uniform potential, so the 16 percent blockage still leaves a few percent here
          expect(Math.abs(r.velocity[at(G, i, j, k) * 3]! - 1)).toBeLessThan(0.08)
        }
      }
    }
  })
  it('is deterministic', () => {
    const r = run()
    const again = solvePotentialFlow(G, CUBE, OPTS)
    expect(again.iterations).toBe(r.iterations)
    expect(Array.from(again.velocity.slice(0, 600))).toEqual(Array.from(r.velocity.slice(0, 600)))
  })
  it('does not modify the solid array', () => {
    const copy = Array.from(CUBE)
    solvePotentialFlow(G, CUBE, { maxIterations: 5 })
    expect(Array.from(CUBE)).toEqual(copy)
  })
})

describe('solvePotentialFlow, limits and robustness', () => {
  it('honours maxIterations: stops there and reports not converged', () => {
    const r = solvePotentialFlow(G, CUBE, { maxIterations: 3, tolerance: 1e-12 })
    expect(r.iterations).toBe(3)
    expect(r.converged).toBe(false)
    for (const v of r.velocity) expect(Number.isFinite(v)).toBe(true)
  })
  it('stays finite with a body that touches the floor and a side wall', () => {
    const g = grid(30, 12, 12)
    const r = solvePotentialFlow(g, boxBody(g, 12, 17, 0, 5, 0, 5), { maxIterations: 3000, tolerance: 1e-5 })
    for (const v of r.velocity) expect(Number.isFinite(v)).toBe(true)
    expect(Number.isFinite(r.residual)).toBe(true)
  })
  it('terminates when a body fills the whole cross-section (no fluid path)', () => {
    const g = grid(30, 10, 10)
    const solid = boxBody(g, 14, 16, 0, 9, 0, 9)
    const t0 = Date.now()
    const r = solvePotentialFlow(g, solid, { maxIterations: 2000 })
    expect(Date.now() - t0).toBeLessThan(5000)
    for (const v of r.velocity) expect(Number.isFinite(v)).toBe(true)
    // a blocked tunnel is a static field: converging to (almost) zero velocity is as acceptable as not converging
    const nearZero = r.velocity.every((v) => Math.abs(v) < 1e-3)
    expect(r.converged === false || nearZero).toBe(true)
  })
  it('terminates when everything is solid', () => {
    const g = grid(6, 6, 6)
    const r = solvePotentialFlow(g, new Uint8Array(216).fill(1), { maxIterations: 100 })
    for (const v of r.velocity) expect(v).toBe(0)
  })
  it('clamps the speed to at most 3 U', () => {
    const g = grid(40, 16, 16)
    // a thin plate across most of the section leaves narrow gaps and a very fast flow
    const plate = boxBody(g, 19, 19, 1, 14, 1, 14)
    const r = solvePotentialFlow(g, plate, { freestream: 2, maxIterations: 6000, tolerance: 1e-5 })
    for (let n = 0; n < g.nx * g.ny * g.nz; n++) expect(speed(r.velocity, n)).toBeLessThanOrEqual(3 * 2 * (1 + 1e-5))
  })
  it('solves a 100 x 32 x 26 grid with a box body within a generous 8 second budget', () => {
    // the browser uses about 150k cells; red-black SOR should need well under a second per few hundred sweeps,
    // so 8 s leaves a wide margin on slow CI machines
    const g = grid(100, 32, 26)
    const solid = boxBody(g, 40, 59, 10, 21, 8, 17)
    const t0 = Date.now()
    const r = solvePotentialFlow(g, solid, { maxIterations: 20000, tolerance: 1e-5 })
    const elapsed = Date.now() - t0
    expect(r.converged).toBe(true)
    expect(elapsed).toBeLessThan(8000)
    for (const v of r.velocity) expect(Number.isFinite(v)).toBe(true)
  }, 20000)
})
