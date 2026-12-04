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
