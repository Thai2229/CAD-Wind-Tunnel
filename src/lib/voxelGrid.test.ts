import { describe, expect, it } from 'vitest'
import { cellCenter, gridIndex, worldToCell, type VoxelGrid } from './voxelGrid'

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
