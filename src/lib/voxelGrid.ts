import type { Vec3 } from './flowField'

// A regular grid of cubic cells. Cell (i, j, k) is stored at i + nx * (j + ny * k): x fastest.
export type VoxelGrid = { nx: number; ny: number; nz: number; cell: number; origin: Vec3 }

export function gridIndex(g: VoxelGrid, i: number, j: number, k: number): number {
  return i + g.nx * (j + g.ny * k)
}

export function cellCenter(g: VoxelGrid, i: number, j: number, k: number): Vec3 {
  return [g.origin[0] + (i + 0.5) * g.cell, g.origin[1] + (j + 0.5) * g.cell, g.origin[2] + (k + 0.5) * g.cell]
}

// The cell holding a point, or null outside the grid (or for NaN).
export function worldToCell(g: VoxelGrid, p: Vec3): [number, number, number] | null {
  const i = Math.floor((p[0] - g.origin[0]) / g.cell)
  const j = Math.floor((p[1] - g.origin[1]) / g.cell)
  const k = Math.floor((p[2] - g.origin[2]) / g.cell)
  if (!(i >= 0 && j >= 0 && k >= 0 && i < g.nx && j < g.ny && k < g.nz)) return null
  return [i, j, k]
}

// The finest cubic cells that keep the whole section within maxCells, but at least 8 cells across the smallest side.
// The grid starts at the section's min corner (x from -L/2, y from the floor, z from -W/2).
export function chooseGrid(section: { L: number; W: number; H: number }, maxCells: number): VoxelGrid {
  const { L, W, H } = section
  const dims = (c: number): [number, number, number] => [Math.ceil(L / c - 1e-9), Math.ceil(H / c - 1e-9), Math.ceil(W / c - 1e-9)]
  const coarsest = Math.min(L, W, H) / 8
  let lo = 1e-6
  let hi = Math.max(L, W, H)
  for (let n = 0; n < 60; n++) {
    const mid = (lo + hi) / 2
    const [a, b, c] = dims(mid)
    if (a * b * c <= maxCells) hi = mid
    else lo = mid
  }
  const cell = Math.min(hi, coarsest)
  const [nx, ny, nz] = dims(cell)
  return { nx, ny, nz, cell, origin: [-L / 2, 0, -W / 2] }
}
