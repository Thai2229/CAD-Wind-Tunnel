import type { VoxelGrid } from './voxelGrid'

export type PotentialOptions = {
  /** speed of the undisturbed flow along +x (default 1) */
  freestream?: number
  maxIterations?: number
  /** stop when the largest cell imbalance, in units of the freestream, falls below this */
  tolerance?: number
}

export type PotentialResult = {
  /** x, y, z velocity per cell (3 floats each); exactly zero inside solid cells */
  velocity: Float32Array
  iterations: number
  residual: number
  converged: boolean
}

const NEG_X = 1
const POS_X = 2
const NEG_Y = 4
const POS_Y = 8
const NEG_Z = 16
const POS_Z = 32
const MAX_SPEED_RATIO = 3
const CHECK_EVERY = 5

// Potential flow (laplace of phi = 0) through the solver box around a solid body, by red-black SOR on a cell-centred grid.
// phi is fixed at the two x ends (a uniform stream there) and has zero normal gradient on the solver box walls and on
// every solid face. The velocity is the gradient of phi, clamped to 3 times the freestream.
export function solvePotentialFlow(grid: VoxelGrid, solid: Uint8Array, options: PotentialOptions = {}): PotentialResult {
  const U = options.freestream ?? 1
  const maxIterations = options.maxIterations ?? 4000
  const tolerance = options.tolerance ?? 1e-5
  const { nx, ny, nz } = grid
  const h = grid.cell
  const total = nx * ny * nz
  const layer = nx * ny
  const half = (nx * h) / 2
  const phiLeft = -U * half
  const phiRight = U * half

  // per fluid cell: which neighbours it exchanges with, the fixed end-plane contribution, and 1 / (sum of weights).
  // An end plane sits half a cell away, so it weighs twice as much as a neighbouring cell.
  const open = new Uint8Array(total)
  const fixed = new Float64Array(total)
  const inverse = new Float64Array(total)
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const n = i + nx * j + layer * k
        if (solid[n]) continue
        let bits = 0
        let weight = 0
        let end = 0
        if (i > 0) {
          if (!solid[n - 1]) {
            bits |= NEG_X
            weight += 1
          }
        } else {
          weight += 2
          end += 2 * phiLeft
        }
        if (i < nx - 1) {
          if (!solid[n + 1]) {
            bits |= POS_X
            weight += 1
          }
        } else {
          weight += 2
          end += 2 * phiRight
        }
        if (j > 0 && !solid[n - nx]) {
          bits |= NEG_Y
          weight += 1
        }
        if (j < ny - 1 && !solid[n + nx]) {
          bits |= POS_Y
          weight += 1
        }
        if (k > 0 && !solid[n - layer]) {
          bits |= NEG_Z
          weight += 1
        }
        if (k < nz - 1 && !solid[n + layer]) {
          bits |= POS_Z
          weight += 1
        }
        open[n] = bits
        fixed[n] = end
        if (weight > 0) inverse[n] = 1 / weight
      }
    }
  }

  // start from the undisturbed stream, so an empty box is already solved
  const phi = new Float64Array(total)
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) phi[i + nx * j + layer * k] = U * ((i + 0.5) * h - half)
    }
  }

  const neighbourSum = (n: number): number => {
    const bits = open[n]!
    let s = fixed[n]!
    if (bits & NEG_X) s += phi[n - 1]!
    if (bits & POS_X) s += phi[n + 1]!
    if (bits & NEG_Y) s += phi[n - nx]!
    if (bits & POS_Y) s += phi[n + nx]!
    if (bits & NEG_Z) s += phi[n - layer]!
    if (bits & POS_Z) s += phi[n + layer]!
    return s
  }

  const residualNow = (): number => {
    let worst = 0
    for (let n = 0; n < total; n++) {
      const inv = inverse[n]!
      if (inv === 0) continue
      const r = Math.abs(neighbourSum(n) - phi[n]! / inv)
      if (r > worst) worst = r
    }
    return worst / (h * Math.max(Math.abs(U), 1e-9))
  }

  const omega = 2 / (1 + Math.sin(Math.PI / Math.max(nx, ny, nz)))
  let iterations = 0
  let residual = residualNow()
  let converged = residual < tolerance
  while (!converged && iterations < maxIterations) {
    for (let colour = 0; colour < 2; colour++) {
      for (let k = 0; k < nz; k++) {
        for (let j = 0; j < ny; j++) {
          const row = nx * j + layer * k
          for (let i = (colour + j + k) & 1; i < nx; i += 2) {
            const n = row + i
            const inv = inverse[n]!
            if (inv === 0) continue
            const bits = open[n]!
            let s = fixed[n]!
            if (bits & NEG_X) s += phi[n - 1]!
            if (bits & POS_X) s += phi[n + 1]!
            if (bits & NEG_Y) s += phi[n - nx]!
            if (bits & POS_Y) s += phi[n + nx]!
            if (bits & NEG_Z) s += phi[n - layer]!
            if (bits & POS_Z) s += phi[n + layer]!
            phi[n] = phi[n]! + omega * (s * inv - phi[n]!)
          }
        }
      }
    }
    iterations++
    if (iterations % CHECK_EVERY === 0 || iterations === maxIterations) {
      residual = residualNow()
      converged = residual < tolerance
    }
  }

  // velocity = grad(phi), central differences; a solid or wall neighbour counts as "same value as me" (zero normal
  // gradient) and an end plane as its fixed potential mirrored through the cell
  const velocity = new Float32Array(total * 3)
  const limit = MAX_SPEED_RATIO * Math.abs(U)
  const inv2h = 1 / (2 * h)
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const n = i + nx * j + layer * k
        if (solid[n]) continue
        const p = phi[n]!
        const bits = open[n]!
        let xl = p
        let xr = p
        if (i === 0) xl = 2 * phiLeft - p
        else if (bits & NEG_X) xl = phi[n - 1]!
        if (i === nx - 1) xr = 2 * phiRight - p
        else if (bits & POS_X) xr = phi[n + 1]!
        let yl = p
        let yr = p
        let zl = p
        let zr = p
        if (bits & NEG_Y) yl = phi[n - nx]!
        if (bits & POS_Y) yr = phi[n + nx]!
        if (bits & NEG_Z) zl = phi[n - layer]!
        if (bits & POS_Z) zr = phi[n + layer]!
        let vx = (xr - xl) * inv2h
        let vy = (yr - yl) * inv2h
        let vz = (zr - zl) * inv2h
        const speed = Math.sqrt(vx * vx + vy * vy + vz * vz)
        if (!Number.isFinite(speed)) {
          vx = 0
          vy = 0
          vz = 0
        } else if (speed > limit) {
          const f = limit / speed
          vx *= f
          vy *= f
          vz *= f
        }
        velocity[n * 3] = vx
        velocity[n * 3 + 1] = vy
        velocity[n * 3 + 2] = vz
      }
    }
  }
  return { velocity, iterations, residual, converged }
}
