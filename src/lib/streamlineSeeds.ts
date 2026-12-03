import type { Vec3 } from './flowField'

const SHADOW = 1.4

function spaced(a: number, b: number, n: number): number[] {
  const out: number[] = []
  if (n === 1) return [(a + b) / 2]
  for (let i = 0; i < n; i++) out.push(a + ((b - a) * i) / (n - 1))
  return out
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
