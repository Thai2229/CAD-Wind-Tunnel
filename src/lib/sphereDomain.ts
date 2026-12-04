import type { Vec3 } from './flowField'
import type { VoxelGrid } from './voxelGrid'

// The box the flow solver works in, in the wind frame: the sphere of radius 3 plus one unit of run-up in front and
// behind (x), so the stream is undisturbed where the potential is held fixed.
export const SOLVER_BOX: { min: Vec3; max: Vec3 } = { min: [-4, -3, -3], max: [4, 3, 3] }

// The finest cubic cells that keep the box within maxCells, but at least 8 cells across its smallest side. The grid
// starts at the box's min corner. Throws for an empty, inverted or non-finite box.
export function chooseGridBox(min: Vec3, max: Vec3, maxCells: number): VoxelGrid {
  const extent: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]]
  if (!extent.every((v) => Number.isFinite(v) && v > 0)) throw new Error('chooseGridBox: the box is empty or invalid')
  const dims = (c: number): [number, number, number] => [
    Math.ceil(extent[0] / c - 1e-9),
    Math.ceil(extent[1] / c - 1e-9),
    Math.ceil(extent[2] / c - 1e-9),
  ]
  let lo = 1e-6
  let hi = Math.max(extent[0], extent[1], extent[2])
  for (let n = 0; n < 60; n++) {
    const mid = (lo + hi) / 2
    const [a, b, c] = dims(mid)
    if (a * b * c <= maxCells) hi = mid
    else lo = mid
  }
  const cell = Math.min(hi, Math.min(extent[0], extent[1], extent[2]) / 8)
  const [nx, ny, nz] = dims(cell)
  return { nx, ny, nz, cell, origin: [min[0], min[1], min[2]] }
}
