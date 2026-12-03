import type { VoxelGrid } from './voxelGrid'

// Sample spacing on a triangle, as a fraction of a cell. Fine enough that no cell the surface passes through is skipped.
const SAMPLE = 1 / 3
const MAX_SAMPLES_PER_EDGE = 4000

// Turns a triangle mesh (indexed, or a plain soup of 9 floats per triangle) into a solid mask on the grid: 1 inside or on
// the surface, 0 in the open air. The surface is marked by sampling every triangle, then the open air is found by
// flooding in from the grid boundary, so everything the flood cannot reach counts as solid. A mesh with holes therefore
// leaks: its inside stays open. Triangles with non-finite or zero-area corners are ignored.
export function voxelizeMesh(positions: Float32Array, indices: Uint32Array | null, grid: VoxelGrid): Uint8Array {
  const { nx, ny, nz, cell } = grid
  const total = nx * ny * nz
  const mark = new Uint8Array(total)
  const ox = grid.origin[0]
  const oy = grid.origin[1]
  const oz = grid.origin[2]
  let triangles = Math.floor(positions.length / 9)
  if (indices) triangles = Math.floor(indices.length / 3)

  const put = (x: number, y: number, z: number) => {
    const i = Math.floor((x - ox) / cell)
    const j = Math.floor((y - oy) / cell)
    const k = Math.floor((z - oz) / cell)
    if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz) mark[i + nx * (j + ny * k)] = 1
  }

  for (let t = 0; t < triangles; t++) {
    let a = t * 3
    let b = t * 3 + 1
    let c = t * 3 + 2
    if (indices) {
      a = indices[a]!
      b = indices[b]!
      c = indices[c]!
    }
    const ax = positions[a * 3] ?? NaN
    const ay = positions[a * 3 + 1] ?? NaN
    const az = positions[a * 3 + 2] ?? NaN
    const bx = positions[b * 3] ?? NaN
    const by = positions[b * 3 + 1] ?? NaN
    const bz = positions[b * 3 + 2] ?? NaN
    const cx = positions[c * 3] ?? NaN
    const cy = positions[c * 3 + 1] ?? NaN
    const cz = positions[c * 3 + 2] ?? NaN
    if (!Number.isFinite(ax + ay + az + bx + by + bz + cx + cy + cz)) continue
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az
    const nxv = e1y * e2z - e1z * e2y
    const nyv = e1z * e2x - e1x * e2z
    const nzv = e1x * e2y - e1y * e2x
    if (Math.sqrt(nxv * nxv + nyv * nyv + nzv * nzv) < 1e-12) continue
    const l1 = e1x * e1x + e1y * e1y + e1z * e1z
    const l2 = e2x * e2x + e2y * e2y + e2z * e2z
    const dx = e2x - e1x, dy = e2y - e1y, dz = e2z - e1z
    const l3 = dx * dx + dy * dy + dz * dz
    const longest = Math.sqrt(Math.max(l1, l2, l3))
    const n = Math.min(MAX_SAMPLES_PER_EDGE, Math.max(2, Math.ceil(longest / (cell * SAMPLE))))
    for (let u = 0; u <= n; u++) {
      const fu = u / n
      for (let v = 0; v <= n - u; v++) {
        const fv = v / n
        put(ax + e1x * fu + e2x * fv, ay + e1y * fu + e2y * fv, az + e1z * fu + e2z * fv)
      }
    }
  }

  // open air = reached from the boundary without crossing a marked cell
  const air = new Uint8Array(total)
  const stack = new Int32Array(total)
  let top = 0
  const seed = (n: number) => {
    if (air[n] === 0 && mark[n] === 0) {
      air[n] = 1
      stack[top++] = n
    }
  }
  const layer = nx * ny
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        if (i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1) seed(i + nx * j + layer * k)
      }
    }
  }
  while (top > 0) {
    const n = stack[--top]!
    const i = n % nx
    const j = Math.floor(n / nx) % ny
    const k = Math.floor(n / layer)
    if (i > 0) seed(n - 1)
    if (i < nx - 1) seed(n + 1)
    if (j > 0) seed(n - nx)
    if (j < ny - 1) seed(n + nx)
    if (k > 0) seed(n - layer)
    if (k < nz - 1) seed(n + layer)
  }
  const solid = new Uint8Array(total)
  for (let n = 0; n < total; n++) solid[n] = 1 - air[n]!
  return solid
}
