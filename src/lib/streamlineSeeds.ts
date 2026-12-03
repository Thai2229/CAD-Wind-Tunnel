import type { Vec3 } from './flowField'

const MARGIN = 0.35
const INLET_OFFSET = 0.2
const COARSE_Y = 6
const COARSE_Z = 8
const DENSE = 5
const SHADOW = 1.4

function spaced(a: number, b: number, n: number): number[] {
  const out: number[] = []
  if (n === 1) return [(a + b) / 2]
  for (let i = 0; i < n; i++) out.push(a + ((b - a) * i) / (n - 1))
  return out
}

// Where streamlines start: a coarse grid over the whole inlet plane, plus a denser grid over the model's shadow
// (its cross-section grown by 40 percent, clipped to the section) with lines through the shadow centre.
// The shadow grid comes first so a small budget keeps it. Seeds are unique and at least MARGIN from the walls.
export function streamlineSeeds(
  section: { L: number; W: number; H: number },
  body: { center: Vec3; halfExtents: Vec3 } | null,
  maxSeeds: number,
): Vec3[] {
  const x = -section.L / 2 + INLET_OFFSET
  const y0 = MARGIN
  const y1 = section.H - MARGIN
  const z0 = -section.W / 2 + MARGIN
  const z1 = section.W / 2 - MARGIN
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  const seen = new Set<string>()
  const out: Vec3[] = []
  const add = (y: number, z: number) => {
    const yy = clamp(y, y0, y1)
    const zz = clamp(z, z0, z1)
    const key = `${yy.toFixed(9)},${zz.toFixed(9)}`
    if (seen.has(key)) return
    seen.add(key)
    out.push([x, yy, zz])
  }
  if (body) {
    const [, cy, cz] = body.center
    const ys = spaced(clamp(cy - body.halfExtents[1] * SHADOW, y0, y1), clamp(cy + body.halfExtents[1] * SHADOW, y0, y1), DENSE)
    const zs = spaced(clamp(cz - body.halfExtents[2] * SHADOW, z0, z1), clamp(cz + body.halfExtents[2] * SHADOW, z0, z1), DENSE)
    ys.push(clamp(cy, y0, y1))
    zs.push(clamp(cz, z0, z1))
    for (const y of ys) {
      for (const z of zs) add(y, z)
    }
  }
  for (const y of spaced(y0, y1, COARSE_Y)) {
    for (const z of spaced(z0, z1, COARSE_Z)) add(y, z)
  }
  return out.slice(0, Math.max(0, maxSeeds))
}

const DISC_LIMIT = 0.92
const DISC_COARSE = 9
const DISC_DENSE = 5

// Seeds for the sphere room, on the inlet plane x = inletX in the wind frame: a coarse grid over the disc the sphere
// casts (out to 92 percent of its radius, so lines start inside it), plus a denser grid over the model's shadow (its
// cross-section grown by 40 percent) with lines through the shadow centre. Seeds outside the disc are dropped. The shadow
// grid comes first so a small budget keeps it. Unique seeds only.
export function streamlineSeedsInSphere(
  radius: number,
  body: { center: Vec3; halfExtents: Vec3 } | null,
  maxSeeds: number,
  inletX: number,
): Vec3[] {
  const limit = DISC_LIMIT * radius
  const seen = new Set<string>()
  const out: Vec3[] = []
  const add = (y: number, z: number) => {
    if (Math.hypot(y, z) > limit + 1e-12) return
    const key = `${y.toFixed(9)},${z.toFixed(9)}`
    if (seen.has(key)) return
    seen.add(key)
    out.push([inletX, y, z])
  }
  if (body) {
    const [, cy, cz] = body.center
    const hy = body.halfExtents[1] * SHADOW
    const hz = body.halfExtents[2] * SHADOW
    const ys = spaced(cy - hy, cy + hy, DISC_DENSE)
    const zs = spaced(cz - hz, cz + hz, DISC_DENSE)
    ys.push(cy)
    zs.push(cz)
    for (const y of ys) {
      for (const z of zs) add(y, z)
    }
  }
  for (const y of spaced(-limit, limit, DISC_COARSE)) {
    for (const z of spaced(-limit, limit, DISC_COARSE)) add(y, z)
  }
  return out.slice(0, Math.max(0, maxSeeds))
}
