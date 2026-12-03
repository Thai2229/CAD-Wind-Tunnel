import type { Vec3 } from './flowField'

const MARGIN = 0.35
const INLET_OFFSET = 0.2
const COARSE_Y = 8
const COARSE_Z = 10
const DENSE = 7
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
