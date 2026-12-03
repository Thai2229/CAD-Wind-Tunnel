import type { Vec3 } from './flowField'
import type { VoxelGrid } from './voxelGrid'

export type FlowSampler = {
  /** velocity at a point, written into out: trilinear over fluid cells only, zero in solid cells, the freestream outside the grid */
  sample: (p: Vec3, out: Vec3) => Vec3
  isSolid: (p: Vec3) => boolean
  /** local speed over the freestream */
  speedRatio: (p: Vec3) => number
}

// Reads a solved flow field at any point. Solid cells never feed the interpolation (their stored values are ignored), so
// a wall does not drag nearby samples towards zero. No allocations per call.
export function createFlowSampler(grid: VoxelGrid, solid: Uint8Array, velocity: Float32Array, freestream: number): FlowSampler {
  const { nx, ny, nz, cell } = grid
  const ox = grid.origin[0]
  const oy = grid.origin[1]
  const oz = grid.origin[2]
  const layer = nx * ny

  const sample = (p: Vec3, out: Vec3): Vec3 => {
    const gx = (p[0] - ox) / cell
    const gy = (p[1] - oy) / cell
    const gz = (p[2] - oz) / cell
    const ci = Math.floor(gx)
    const cj = Math.floor(gy)
    const ck = Math.floor(gz)
    if (!(ci >= 0 && cj >= 0 && ck >= 0 && ci < nx && cj < ny && ck < nz)) {
      out[0] = freestream
      out[1] = 0
      out[2] = 0
      return out
    }
    if (solid[ci + nx * cj + layer * ck]) {
      out[0] = 0
      out[1] = 0
      out[2] = 0
      return out
    }
    const fx = gx - 0.5
    const fy = gy - 0.5
    const fz = gz - 0.5
    const i0 = Math.floor(fx)
    const j0 = Math.floor(fy)
    const k0 = Math.floor(fz)
    const tx = fx - i0
    const ty = fy - j0
    const tz = fz - k0
    let sx = 0
    let sy = 0
    let sz = 0
    let sw = 0
    for (let dk = 0; dk < 2; dk++) {
      const k = Math.min(nz - 1, Math.max(0, k0 + dk))
      let wz = tz
      if (dk === 0) wz = 1 - tz
      for (let dj = 0; dj < 2; dj++) {
        const j = Math.min(ny - 1, Math.max(0, j0 + dj))
        let wy = ty
        if (dj === 0) wy = 1 - ty
        for (let di = 0; di < 2; di++) {
          const i = Math.min(nx - 1, Math.max(0, i0 + di))
          const n = i + nx * j + layer * k
          if (solid[n]) continue
          let wx = tx
          if (di === 0) wx = 1 - tx
          const w = wx * wy * wz
          sx += w * velocity[n * 3]!
          sy += w * velocity[n * 3 + 1]!
          sz += w * velocity[n * 3 + 2]!
          sw += w
        }
      }
    }
    if (sw < 1e-12) {
      out[0] = 0
      out[1] = 0
      out[2] = 0
      return out
    }
    out[0] = sx / sw
    out[1] = sy / sw
    out[2] = sz / sw
    return out
  }

  const scratch: Vec3 = [0, 0, 0]
  return {
    sample,
    isSolid: (p) => {
      const i = Math.floor((p[0] - ox) / cell)
      const j = Math.floor((p[1] - oy) / cell)
      const k = Math.floor((p[2] - oz) / cell)
      if (!(i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz)) return false
      return solid[i + nx * j + layer * k] === 1
    },
    speedRatio: (p) => {
      sample(p, scratch)
      return Math.sqrt(scratch[0] * scratch[0] + scratch[1] * scratch[1] + scratch[2] * scratch[2]) / freestream
    },
  }
}
