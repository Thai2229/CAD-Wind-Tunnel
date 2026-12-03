import type { VoxelGrid } from './voxelGrid'

// Light Jacobi smoothing of a velocity field: each fluid cell becomes the average of itself (weight 2) and its fluid
// neighbours (weight 1 each). Solid cells are never read and stay exactly zero, so nothing leaks through the body.
// It rounds the sharp turn the field makes at a voxel edge (the true flow is singular there), so streamlines bend over
// a few cells instead of one. Returns a new array.
export function smoothVelocity(grid: VoxelGrid, solid: Uint8Array, velocity: Float32Array, passes: number): Float32Array {
  const { nx, ny, nz } = grid
  const layer = nx * ny
  let from = Float32Array.from(velocity)
  let to = new Float32Array(velocity.length)
  for (let pass = 0; pass < passes; pass++) {
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const n = i + nx * j + layer * k
          if (solid[n]) {
            to[n * 3] = 0
            to[n * 3 + 1] = 0
            to[n * 3 + 2] = 0
            continue
          }
          let sx = 2 * from[n * 3]!
          let sy = 2 * from[n * 3 + 1]!
          let sz = 2 * from[n * 3 + 2]!
          let w = 2
          let m = 0
          if (i > 0 && !solid[n - 1]) {
            m = (n - 1) * 3
            sx += from[m]!
            sy += from[m + 1]!
            sz += from[m + 2]!
            w++
          }
          if (i < nx - 1 && !solid[n + 1]) {
            m = (n + 1) * 3
            sx += from[m]!
            sy += from[m + 1]!
            sz += from[m + 2]!
            w++
          }
          if (j > 0 && !solid[n - nx]) {
            m = (n - nx) * 3
            sx += from[m]!
            sy += from[m + 1]!
            sz += from[m + 2]!
            w++
          }
          if (j < ny - 1 && !solid[n + nx]) {
            m = (n + nx) * 3
            sx += from[m]!
            sy += from[m + 1]!
            sz += from[m + 2]!
            w++
          }
          if (k > 0 && !solid[n - layer]) {
            m = (n - layer) * 3
            sx += from[m]!
            sy += from[m + 1]!
            sz += from[m + 2]!
            w++
          }
          if (k < nz - 1 && !solid[n + layer]) {
            m = (n + layer) * 3
            sx += from[m]!
            sy += from[m + 1]!
            sz += from[m + 2]!
            w++
          }
          to[n * 3] = sx / w
          to[n * 3 + 1] = sy / w
          to[n * 3 + 2] = sz / w
        }
      }
    }
    const swap = from
    from = to
    to = swap
  }
  return from
}
