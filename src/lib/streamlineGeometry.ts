import { WAKE_DEFICIT, velocityAt, wakeFactor, type Obstacle, type Vec3 } from './flowField'
import { flowSamplerFor } from './flowProtocol'
import { flowStress, stressColorLinear } from './stress'
import { traceStreamline } from './streamTracer'
import { clipLineToSphere } from './sphereClip'
import { SOLVER_BOX } from './sphereDomain'
import { toModelFrame } from './windFrame'
import { SPHERE_RADIUS } from './windOrigin'
import type { SolvedFlow } from './useFlowField'

// Line segments for the scene: start and end point of each segment, 3 floats each, and a matching linear colour per end.
export type LineBuffers = { positions: Float32Array; colors: Float32Array; segments: number }

// Calm air is drawn dimmer so the disturbed region reads first: brightness 0.45 at stress 0, up to 0.9 at stress 1.
export const FADE_CALM = 0.45
export const FADE_DISTURBED = 0.9
export function lineBrightness(stress: number): number {
  return FADE_CALM + (FADE_DISTURBED - FADE_CALM) * Math.min(1, Math.max(0, stress))
}

const STEP = 0.1
const MAX_STEPS = 600
const BOUNDS = SOLVER_BOX

type Path = { points: Float32Array; stress: Float32Array; count: number }

// Stress of the air at a point: the speed change the solver found, or the visual wake estimate behind the body, whichever is larger.
function stressAt(speedRatio: number, x: number, y: number, z: number, obstacle: Obstacle, scratch: Vec3): number {
  scratch[0] = x
  scratch[1] = y
  scratch[2] = z
  return flowStress(speedRatio, wakeFactor(scratch, obstacle) * WAKE_DEFICIT)
}

// Lines are traced in the wind frame; each is cut to the sphere room (its stress follows its points), turned back
// into the model frame, and packed as segments.
function pack(wind: Path[], rotation: number[]): LineBuffers {
  const paths: Path[] = []
  for (const w of wind) {
    const clipped = clipLineToSphere(w.points, w.stress, w.count, SPHERE_RADIUS)
    if (clipped.count < 2) continue
    paths.push({ points: toModelFrame(clipped.points, rotation), stress: clipped.values, count: clipped.count })
  }
  let segments = 0
  for (const p of paths) segments += Math.max(0, p.count - 1)
  const positions = new Float32Array(segments * 6)
  const colors = new Float32Array(segments * 6)
  const rgb: [number, number, number] = [0, 0, 0]
  let at = 0
  for (const p of paths) {
    for (let n = 0; n + 1 < p.count; n++) {
      for (let end = 0; end < 2; end++) {
        const m = n + end
        positions[at] = p.points[m * 3]!
        positions[at + 1] = p.points[m * 3 + 1]!
        positions[at + 2] = p.points[m * 3 + 2]!
        stressColorLinear(p.stress[m]!, rgb)
        const brightness = lineBrightness(p.stress[m]!)
        colors[at] = rgb[0] * brightness
        colors[at + 1] = rgb[1] * brightness
        colors[at + 2] = rgb[2] * brightness
        at += 3
      }
    }
  }
  return { positions, colors, segments }
}

// Streamlines through a solved flow field: they go around the body, because the field does.
export function numericLines(field: SolvedFlow, seeds: Vec3[]): LineBuffers {
  const sampler = flowSamplerFor(field)
  const scratch: Vec3 = [0, 0, 0]
  const paths: Path[] = []
  for (const seed of seeds) {
    const line = traceStreamline(sampler, seed, { step: STEP, maxSteps: MAX_STEPS, bounds: BOUNDS })
    if (line.count < 2) continue
    const stress = new Float32Array(line.count)
    for (let n = 0; n < line.count; n++) {
      stress[n] = stressAt(line.speedRatios[n]!, line.points[n * 3]!, line.points[n * 3 + 1]!, line.points[n * 3 + 2]!, field.obstacle, scratch)
    }
    paths.push({ points: line.points, stress, count: line.count })
  }
  return pack(paths, field.rotation)
}

// The first-draft flow: potential flow around an ellipsoid fitted to the bounding box (in the wind frame). Used with no model (straight
// lines) and when the real solve fails.
export function analyticLines(obstacle: Obstacle, seeds: Vec3[], rotation: number[]): LineBuffers {
  const scratch: Vec3 = [0, 0, 0]
  const v: Vec3 = [0, 0, 0]
  const paths: Path[] = []
  for (const seed of seeds) {
    const points = new Float32Array((MAX_STEPS + 1) * 3)
    const stress = new Float32Array(MAX_STEPS + 1)
    let count = 0
    let x = seed[0]
    let y = seed[1]
    let z = seed[2]
    const direction = (px: number, py: number, pz: number): number => {
      scratch[0] = px
      scratch[1] = py
      scratch[2] = pz
      velocityAt(scratch, obstacle, 1, v)
      const s = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
      if (!Number.isFinite(s) || s < 1e-4) return -1
      v[0] /= s
      v[1] /= s
      v[2] /= s
      return s
    }
    const record = (speed: number) => {
      points[count * 3] = x
      points[count * 3 + 1] = y
      points[count * 3 + 2] = z
      stress[count] = stressAt(speed, x, y, z, obstacle, scratch)
      count++
    }
    let speed = direction(x, y, z)
    if (speed < 0) continue
    record(speed)
    for (let i = 0; i < MAX_STEPS && x < BOUNDS.max[0]; i++) {
      if (direction(x, y, z) < 0) break
      const mx = x + (v[0] * STEP) / 2
      const my = y + (v[1] * STEP) / 2
      const mz = z + (v[2] * STEP) / 2
      speed = direction(mx, my, mz)
      if (speed < 0) break
      const nx = x + v[0] * STEP
      const ny = y + v[1] * STEP
      const nz = z + v[2] * STEP
      if (!Number.isFinite(nx + ny + nz) || Math.abs(ny) > BOUNDS.max[1] || Math.abs(nz) > BOUNDS.max[2]) break
      x = nx
      y = ny
      z = nz
      record(speed)
    }
    paths.push({ points, stress, count })
  }
  return pack(paths, rotation)
}
