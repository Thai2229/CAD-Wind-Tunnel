import { describe, expect, it } from 'vitest'
import type { Vec3 } from './flowField'
import { SOLVER_BOX, chooseGridBox } from './sphereDomain'

describe('SOLVER_BOX', () => {
  it('encloses the radius 3 sphere with one unit of run-up in front and behind', () => {
    expect(SOLVER_BOX).toEqual({ min: [-4, -3, -3], max: [4, 3, 3] })
  })
})

describe('chooseGridBox', () => {
  const { min, max } = SOLVER_BOX

  it('stays within the cell budget and uses most of it', () => {
    const g = chooseGridBox(min, max, 150_000)
    const n = g.nx * g.ny * g.nz
    expect(n).toBeLessThanOrEqual(150_000)
    expect(n).toBeGreaterThan(100_000)
  })
  it('starts exactly at the min corner and covers the box with less than one cell of overshoot', () => {
    const g = chooseGridBox(min, max, 150_000)
    expect(g.origin).toEqual(min)
    const dims = [g.nx, g.ny, g.nz]
    for (let a = 0; a < 3; a++) {
      const extent = max[a]! - min[a]!
      expect(dims[a]! * g.cell).toBeGreaterThanOrEqual(extent - 1e-9)
      expect((dims[a]! - 1) * g.cell).toBeLessThan(extent)
    }
  })
  it('has a cell size between 0.1 and 0.15 for the default box', () => {
    const g = chooseGridBox(min, max, 150_000)
    expect(g.cell).toBeGreaterThan(0.1)
    expect(g.cell).toBeLessThan(0.15)
  })
  it('uses cells as small as the budget allows', () => {
    const g = chooseGridBox(min, max, 150_000)
    const finer = g.cell * 0.9
    const n = Math.ceil(8 / finer) * Math.ceil(6 / finer) * Math.ceil(6 / finer)
    expect(n).toBeGreaterThan(150_000)
  })
  it('is deterministic and gets finer as the budget grows', () => {
    expect(chooseGridBox(min, max, 150_000)).toEqual(chooseGridBox(min, max, 150_000))
    expect(chooseGridBox(min, max, 300_000).cell).toBeLessThan(chooseGridBox(min, max, 50_000).cell)
  })
  it('keeps at least 8 cells across the smallest dimension even for a tiny budget', () => {
    const g = chooseGridBox(min, max, 100)
    expect(Math.min(g.ny, g.nz)).toBeGreaterThanOrEqual(8)
    expect(g.nx).toBeGreaterThanOrEqual(g.ny)
    expect(g.cell).toBeGreaterThan(0)
    expect(Number.isFinite(g.cell)).toBe(true)
  })
  it('handles a box that is not centred on the origin', () => {
    const lo: Vec3 = [1, 2, 3]
    const hi: Vec3 = [3, 6, 4]
    const g = chooseGridBox(lo, hi, 20_000)
    expect(g.origin).toEqual(lo)
    expect(g.nx * g.ny * g.nz).toBeLessThanOrEqual(20_000)
    expect(g.nx * g.cell).toBeGreaterThanOrEqual(2 - 1e-9)
    expect(g.ny * g.cell).toBeGreaterThanOrEqual(4 - 1e-9)
    expect(g.nz * g.cell).toBeGreaterThanOrEqual(1 - 1e-9)
    expect(g.nz).toBeGreaterThanOrEqual(8)
  })
  it.each([
    [[0, 0, 0], [0, 1, 1]],
    [[0, 0, 0], [1, 0, 1]],
    [[1, 1, 1], [0, 2, 2]],
    [[0, 0, 0], [-1, -1, -1]],
    [[NaN, 0, 0], [1, 1, 1]],
    [[0, 0, 0], [Infinity, 1, 1]],
  ] as [Vec3, Vec3][])('throws a clear error for the degenerate box %j to %j', (lo, hi) => {
    expect(() => chooseGridBox(lo, hi, 1000)).toThrow(/box|size|empty|degenerate|invalid/i)
  })
})
