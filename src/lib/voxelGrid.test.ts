import { describe, expect, it } from 'vitest'
import { SECTION } from './tunnel'
import { cellCenter, chooseGrid, gridIndex, worldToCell, type VoxelGrid } from './voxelGrid'

const g: VoxelGrid = { nx: 5, ny: 4, nz: 3, cell: 0.5, origin: [-1, 0, -2] }

describe('gridIndex', () => {
  it('has x fastest, then y, then z', () => {
    expect(gridIndex(g, 0, 0, 0)).toBe(0)
    expect(gridIndex(g, 1, 0, 0)).toBe(1)
    expect(gridIndex(g, 0, 1, 0)).toBe(5)
    expect(gridIndex(g, 0, 0, 1)).toBe(20)
    expect(gridIndex(g, 4, 3, 2)).toBe(5 * 4 * 3 - 1)
  })
  it('is a bijection over the grid', () => {
    const seen = new Set<number>()
    for (let k = 0; k < g.nz; k++) {
      for (let j = 0; j < g.ny; j++) {
        for (let i = 0; i < g.nx; i++) seen.add(gridIndex(g, i, j, k))
      }
    }
    expect(seen.size).toBe(g.nx * g.ny * g.nz)
  })
})

describe('cellCenter and worldToCell', () => {
  it('puts centres half a cell from the origin', () => {
    expect(cellCenter(g, 0, 0, 0)).toEqual([-0.75, 0.25, -1.75])
    expect(cellCenter(g, 4, 3, 2)).toEqual([1.25, 1.75, -0.75])
  })
  it('round-trips every cell centre', () => {
    for (let k = 0; k < g.nz; k++) {
      for (let j = 0; j < g.ny; j++) {
        for (let i = 0; i < g.nx; i++) {
          expect(worldToCell(g, cellCenter(g, i, j, k))).toEqual([i, j, k])
        }
      }
    }
  })
  it('maps the min corner to cell 0,0,0 and points just inside the far corner to the last cell', () => {
    expect(worldToCell(g, [-1, 0, -2])).toEqual([0, 0, 0])
    expect(worldToCell(g, [1.4999, 1.9999, -0.5001])).toEqual([4, 3, 2])
  })
  it.each([
    [[-1.001, 0.5, -1]],
    [[0, -0.001, -1]],
    [[0, 0.5, -2.001]],
    [[1.501, 0.5, -1]],
    [[0, 2.001, -1]],
    [[0, 0.5, -0.499]],
    [[NaN, 0.5, -1]],
    [[0, Infinity, -1]],
  ] as [[number, number, number]][])('returns null outside the grid for %j', (p) => {
    expect(worldToCell(g, p)).toBeNull()
  })
})

describe('chooseGrid', () => {
  const section = { L: SECTION.L, W: SECTION.W, H: SECTION.H }

  it('stays within the cell budget for the default section', () => {
    const grid = chooseGrid(section, 150_000)
    expect(grid.nx * grid.ny * grid.nz).toBeLessThanOrEqual(150_000)
    expect(grid.nx * grid.ny * grid.nz).toBeGreaterThan(100_000)
  })
  it('starts at the min corner of the tunnel section and covers all of it', () => {
    const grid = chooseGrid(section, 150_000)
    expect(grid.origin[0]).toBeCloseTo(-SECTION.L / 2, 12)
    expect(grid.origin[1]).toBeCloseTo(0, 12)
    expect(grid.origin[2]).toBeCloseTo(-SECTION.W / 2, 12)
    // cells cover the section, overshooting by less than one cell
    expect(grid.nx * grid.cell).toBeGreaterThanOrEqual(SECTION.L - 1e-9)
    expect(grid.ny * grid.cell).toBeGreaterThanOrEqual(SECTION.H - 1e-9)
    expect(grid.nz * grid.cell).toBeGreaterThanOrEqual(SECTION.W - 1e-9)
    expect((grid.nx - 1) * grid.cell).toBeLessThan(SECTION.L)
    expect((grid.ny - 1) * grid.cell).toBeLessThan(SECTION.H)
    expect((grid.nz - 1) * grid.cell).toBeLessThan(SECTION.W)
  })
  it('uses cells as small as the budget allows', () => {
    const grid = chooseGrid(section, 150_000)
    const finer = grid.cell * 0.9
    const count = Math.ceil(SECTION.L / finer) * Math.ceil(SECTION.H / finer) * Math.ceil(SECTION.W / finer)
    expect(count).toBeGreaterThan(150_000)
  })
  it('is deterministic', () => {
    expect(chooseGrid(section, 150_000)).toEqual(chooseGrid(section, 150_000))
  })
  it('gives at least 8 cells across the smallest section dimension, even for a tiny budget', () => {
    const tiny = chooseGrid(section, 100)
    // H = 4 is the smallest dimension, so the 8 cell minimum wins over a budget of 100
    expect(tiny.ny).toBeGreaterThanOrEqual(8)
    expect(tiny.nx).toBeGreaterThanOrEqual(tiny.ny)
    expect(Number.isFinite(tiny.cell)).toBe(true)
    expect(tiny.cell).toBeGreaterThan(0)
  })
  it('works for a small non-default section and a huge budget cap', () => {
    const grid = chooseGrid({ L: 2, W: 1, H: 1 }, 5000)
    expect(grid.nx * grid.ny * grid.nz).toBeLessThanOrEqual(5000)
    expect(grid.origin).toEqual([-1, 0, -0.5])
    expect(Math.min(grid.ny, grid.nz)).toBeGreaterThanOrEqual(8)
  })
  it('gets finer as the budget grows', () => {
    expect(chooseGrid(section, 300_000).cell).toBeLessThan(chooseGrid(section, 50_000).cell)
  })
})
