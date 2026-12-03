import { describe, expect, it } from 'vitest'
import { buildFlowBody, geometryParts, windFrameObstacle, type MeshParts } from './flowBody'
import { FLOW_MAX_CELLS, flowSamplerFor, runFlowSolve } from './flowProtocol'
import { flowStress } from './stress'
import { streamlineSeedsInSphere } from './streamlineSeeds'
import { numericLines } from './streamlineGeometry'
import { traceStreamline, type Streamline } from './streamTracer'
import { SOLVER_BOX } from './sphereDomain'
import { MODEL_MAX_RADIUS } from './tunnel'
import { toWindFrame, windRotation } from './windFrame'
import { pointOnSphere, SPHERE_RADIUS, windFromPoint } from './windOrigin'
import { windDirectionInModelFrame } from './windDirection'
import type { Vec3 } from './flowField'
import type { SolvedFlow } from './useFlowField'
import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from 'three'

const INLET_X = -3.8

// A box centred on the origin, as the loader stores a model. size[a] may be 0 for a flat plate.
function boxParts(size: Vec3): MeshParts {
  const v: number[] = []
  for (const x of [-size[0] / 2, size[0] / 2]) {
    for (const y of [-size[1] / 2, size[1] / 2]) {
      for (const z of [-size[2] / 2, size[2] / 2]) v.push(x, y, z)
    }
  }
  const quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]
  const idx: number[] = []
  for (const q of quads) idx.push(q[0]!, q[1]!, q[2]!, q[0]!, q[2]!, q[3]!)
  return [{ positions: new Float32Array(v), indices: new Uint32Array(idx) }]
}

function plateParts(width: number, height: number): MeshParts {
  // zero thickness in z, centred on the origin
  const v = [-width / 2, -height / 2, 0, width / 2, -height / 2, 0, width / 2, height / 2, 0, -width / 2, height / 2, 0]
  return [{ positions: new Float32Array(v), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) }]
}

function pointOf(l: Streamline, n: number): Vec3 {
  return [l.points[n * 3]!, l.points[n * 3 + 1]!, l.points[n * 3 + 2]!]
}

// The whole pipeline for a box at the centre of the sphere and the wind from the point (az, el): the solved field
// in the wind frame, the lines traced in it, and the final lines in the model frame.
function run(parts: MeshParts, size: Vec3, az: number, el: number, maxCells = 50_000) {
  const body = buildFlowBody(parts, az, el)
  const result = runFlowSolve({ positions: body.positions, indices: body.indices, maxCells })
  const obstacle = windFrameObstacle(size, az, el)
  const rotation = windRotation(az, el)
  const field: SolvedFlow = { grid: result.grid, solid: result.solid, velocity: result.velocity, freestream: 1, obstacle, rotation }
  const sampler = flowSamplerFor(field)
  const seeds = streamlineSeedsInSphere(SPHERE_RADIUS, obstacle, 100, INLET_X)
  const traced = seeds.map((seed) => traceStreamline(sampler, seed, { step: 0.1, maxSteps: 600, bounds: SOLVER_BOX }))
  const lines = numericLines(field, seeds)
  return { result, field, sampler, obstacle, rotation, seeds, traced, lines }
}

// Is the model-frame point inside the box [-s/2, s/2] shrunk by `shrink` on every side?
function insideBox(size: Vec3, p: Vec3, shrink: number): boolean {
  return Math.abs(p[0]) < size[0] / 2 - shrink && Math.abs(p[1]) < size[1] / 2 - shrink && Math.abs(p[2]) < size[2] / 2 - shrink
}

const CUBE = (MODEL_MAX_RADIUS / Math.sqrt(3)) * 2
const CUBE_SIZE: Vec3 = [CUBE, CUBE, CUBE]

describe('whole pipeline: the loader scale of a model', () => {
  it('makes a cube of about 1.6 units in a sphere of radius 3', () => {
    expect(CUBE).toBeGreaterThan(1.4)
    expect(CUBE).toBeLessThan(1.8)
    expect(MODEL_MAX_RADIUS).toBeLessThan(SPHERE_RADIUS / 2)
  })
})

// face on, a corner into the wind (the wind along a cube diagonal), and the wind straight down from the north pole
describe.each([
  ['face on, wind from -x', 0, 0],
  ['corner first', 45, 35.26438968],
  ['from the north pole', 0, 90],
])('whole pipeline: a cube with the wind %s', (_name, azimuth, elevation) => {
  const r = run(boxParts(CUBE_SIZE), CUBE_SIZE, azimuth, elevation)
  const wind = windDirectionInModelFrame(azimuth, elevation)

  it('solves on a grid close to the budget and marks the cube as solid', () => {
    const cells = r.result.grid.nx * r.result.grid.ny * r.result.grid.nz
    expect(cells).toBeLessThanOrEqual(50_000)
    expect(cells).toBeGreaterThan(30_000)
    let solid = 0
    for (const v of r.result.solid) solid += v
    const volume = CUBE ** 3 / r.result.grid.cell ** 3
    expect(solid).toBeGreaterThan(volume * 0.7)
    expect(solid).toBeLessThan(volume * 1.6)
    expect(r.result.converged).toBe(true)
  })
  it('keeps every drawn point inside the sphere and none deeper than a quarter cell inside the cube', () => {
    const q = r.result.grid.cell * 0.25
    let points = 0
    for (let i = 0; i < r.lines.positions.length; i += 3) {
      const p: Vec3 = [r.lines.positions[i]!, r.lines.positions[i + 1]!, r.lines.positions[i + 2]!]
      expect(Math.hypot(...p)).toBeLessThanOrEqual(SPHERE_RADIUS + 1e-4)
      expect(insideBox(CUBE_SIZE, p, q)).toBe(false)
      points++
    }
    expect(points).toBeGreaterThan(3000)
    expect(r.lines.segments).toBeGreaterThan(1500)
  })
  it('starts the lines on the side the wind comes from and ends them downwind', () => {
    // a line is drawn from where it enters the sphere: on the surface, on the upwind half
    let starts = 0
    let downwind = 0
    for (let s = 0; s < r.lines.segments; s++) {
      const a: Vec3 = [r.lines.positions[s * 6]!, r.lines.positions[s * 6 + 1]!, r.lines.positions[s * 6 + 2]!]
      const b: Vec3 = [r.lines.positions[s * 6 + 3]!, r.lines.positions[s * 6 + 4]!, r.lines.positions[s * 6 + 5]!]
      const onWind = (p: Vec3) => p[0] * wind[0] + p[1] * wind[1] + p[2] * wind[2]
      if (Math.abs(Math.hypot(...a) - SPHERE_RADIUS) < 1e-3 && onWind(a) < 0) starts++
      if (Math.abs(Math.hypot(...b) - SPHERE_RADIUS) < 1e-3 && onWind(b) > 0) downwind++
    }
    expect(starts).toBeGreaterThan(40)
    expect(downwind).toBeGreaterThan(20)
  })
  it('wraps lines around the body: lines through its shadow bend by more than a tenth of its size', () => {
    const half = r.obstacle.halfExtents
    let wrapped = 0
    for (let s = 0; s < r.seeds.length; s++) {
      const line = r.traced[s]!
      const seed = r.seeds[s]!
      const inShadow = Math.abs(seed[1]) < half[1] * 0.95 && Math.abs(seed[2]) < half[2] * 0.95
      const pastBody = line.count > 0 && line.points[(line.count - 1) * 3]! > half[0] + 0.1
      if (!inShadow || !pastBody) continue
      let deviation = 0
      for (let n = 0; n < line.count; n++) {
        deviation = Math.max(deviation, Math.hypot(line.points[n * 3 + 1]! - seed[1], line.points[n * 3 + 2]! - seed[2]))
      }
      if (deviation > CUBE * 0.1) wrapped++
    }
    expect(wrapped).toBeGreaterThan(5)
  })
  it('either stops the central line in front of the body or sends it around, never into it', () => {
    const central = r.seeds.findIndex((s) => Math.abs(s[1]) < 1e-6 && Math.abs(s[2]) < 1e-6)
    expect(central).toBeGreaterThanOrEqual(0)
    const line = r.traced[central]!
    expect(line.count).toBeGreaterThan(10)
    const lastX = line.points[(line.count - 1) * 3]!
    const half = r.obstacle.halfExtents
    const stoppedInFront = lastX < 0 && lastX > -half[0] - 0.5
    const wentAround = lastX > half[0]
    expect(stoppedInFront || wentAround).toBe(true)
  })
  it('shows high stress close to the front face and low stress at the sphere wall upstream', () => {
    const half = r.obstacle.halfExtents
    const near: Vec3 = [-half[0] - r.result.grid.cell * 0.5, 0, 0]
    const far: Vec3 = [-3.5, 0, 0]
    expect(flowStress(r.sampler.speedRatio(near))).toBeGreaterThan(0.5)
    expect(flowStress(r.sampler.speedRatio(far))).toBeLessThan(0.25)
    expect(flowStress(r.sampler.speedRatio(far))).toBeLessThan(flowStress(r.sampler.speedRatio(near)) / 3)
  })
  it('agrees with the click: the wind origin is on the sphere, and turning the model-frame wind gives +x', () => {
    const p = pointOnSphere(azimuth, elevation)
    expect(Math.hypot(...p)).toBeCloseTo(SPHERE_RADIUS, 12)
    const back = windFromPoint(p)
    expect(back.elevationDeg).toBeCloseTo(elevation, 6)
    const turned = toWindFrame(new Float32Array([-p[0], -p[1], -p[2]]), r.rotation)
    expect(turned[0]).toBeCloseTo(SPHERE_RADIUS, 4)
    expect(turned[1]).toBeCloseTo(0, 4)
    expect(turned[2]).toBeCloseTo(0, 4)
  })
})

describe('whole pipeline: a flat plate broadside to the wind', () => {
  const size: Vec3 = [1.8, 1.4, 0]
  // the plate lies in the x-y plane; with the wind from azimuth 90 it faces the wind squarely
  const r = run(plateParts(1.8, 1.4), size, 90, 0)

  it('lets no line cross the plate', () => {
    // in the wind frame the plate is the rectangle x = 0, |y| < 0.7, |z| < 0.9 (turned: its width runs along z)
    for (const line of r.traced) {
      for (let n = 1; n < line.count; n++) {
        const a = n - 1
        if (line.points[a * 3]! < 0 !== line.points[n * 3]! < 0) {
          const t = line.points[a * 3]! / (line.points[a * 3]! - line.points[n * 3]!)
          const y = line.points[a * 3 + 1]! + (line.points[n * 3 + 1]! - line.points[a * 3 + 1]!) * t
          const z = line.points[a * 3 + 2]! + (line.points[n * 3 + 2]! - line.points[a * 3 + 2]!) * t
          expect(Math.abs(y) < 0.7 && Math.abs(z) < 0.9).toBe(false)
        }
      }
    }
  })
  it('bends the lines around its edges and stagnates in front of it', () => {
    let bent = 0
    for (let s = 0; s < r.seeds.length; s++) {
      const line = r.traced[s]!
      const seed = r.seeds[s]!
      if (line.count === 0 || line.points[(line.count - 1) * 3]! < 1) continue
      let deviation = 0
      for (let n = 0; n < line.count; n++) deviation = Math.max(deviation, Math.hypot(line.points[n * 3 + 1]! - seed[1], line.points[n * 3 + 2]! - seed[2]))
      if (deviation > 0.15) bent++
    }
    expect(bent).toBeGreaterThan(3)
    expect(flowStress(r.sampler.speedRatio([-r.result.grid.cell * 1.2, 0, 0]))).toBeGreaterThan(0.5)
    expect(flowStress(r.sampler.speedRatio([-3.5, 0, 0]))).toBeLessThan(0.25)
  })
})

describe('geometryParts', () => {
  it('copies indexed and plain geometries into typed arrays and skips empty ones', () => {
    const a = new BufferGeometry()
    a.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
    a.setIndex(new Uint16BufferAttribute([0, 1, 2], 1))
    const b = new BufferGeometry()
    b.setAttribute('position', new Float32BufferAttribute([0, 0, 1, 1, 0, 1, 0, 1, 1], 3))
    const c = new BufferGeometry()
    const parts = geometryParts([a, b, c])
    expect(parts).toHaveLength(2)
    expect(parts[0]!.indices).toBeInstanceOf(Uint32Array)
    expect(Array.from(parts[0]!.indices!)).toEqual([0, 1, 2])
    expect(parts[1]!.indices).toBeNull()
    expect(parts[1]!.positions.length).toBe(9)
  })
})

describe('the default budget', () => {
  it('is the 150 thousand cells the browser uses', () => {
    expect(FLOW_MAX_CELLS).toBe(150_000)
  })
})

// Smooth potential flow does not loop: a line over a cube turns about 90 degrees up and 90 degrees down at most,
// and never runs backwards for more than a cell. The grid is the one the browser uses.
function turning(line: Streamline): number {
  let total = 0
  for (let n = 2; n < line.count; n++) {
    const a = pointOf(line, n - 2)
    const b = pointOf(line, n - 1)
    const c = pointOf(line, n)
    const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const v: Vec3 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]]
    const lu = Math.hypot(...u)
    const lv = Math.hypot(...v)
    if (lu < 1e-9 || lv < 1e-9) continue
    const cos = Math.min(1, Math.max(-1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv)))
    total += Math.acos(cos)
  }
  return total
}

function sharpestTurn(line: Streamline): number {
  let worst = 0
  for (let n = 2; n < line.count; n++) {
    const a = pointOf(line, n - 2)
    const b = pointOf(line, n - 1)
    const c = pointOf(line, n)
    const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const v: Vec3 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]]
    const lu = Math.hypot(...u)
    const lv = Math.hypot(...v)
    // only full-size steps: the tracer shortens steps in slow air, and tiny steps say little about curvature
    if (lu < 0.09 || lv < 0.09) continue
    const cos = Math.min(1, Math.max(-1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv)))
    worst = Math.max(worst, Math.acos(cos))
  }
  return worst
}

function backtrack(line: Streamline): number {
  let total = 0
  for (let n = 1; n < line.count; n++) total += Math.max(0, pointOf(line, n - 1)[0] - pointOf(line, n)[0])
  return total
}

describe.each([
  ['a cube head on', boxParts(CUBE_SIZE), CUBE_SIZE, 0, 0],
  ['a cube turned 45 degrees', boxParts(CUBE_SIZE), CUBE_SIZE, 45, 0],
  ['a cube with the wind from above', boxParts(CUBE_SIZE), CUBE_SIZE, 0, 90],
  ['a flat plate broadside', plateParts(1.8, 1.4), [1.8, 1.4, 0] as Vec3, 90, 0],
])('smooth lines on the browser grid: %s', (_name, parts, size, azimuth, elevation) => {
  const solved = run(parts, size, azimuth, elevation, FLOW_MAX_CELLS)

  it('never runs backwards in x by more than one cell in total', () => {
    let worst = 0
    for (const line of solved.traced) worst = Math.max(worst, backtrack(line))
    expect(worst).toBeLessThanOrEqual(solved.field.grid.cell)
  })
  it('never turns by more than 0.5 radians in one 0.1 step: no tight curls (bend radius of at least 0.2, 1.5 cells)', () => {
    let worst = 0
    for (const line of solved.traced) worst = Math.max(worst, sharpestTurn(line))
    expect(worst).toBeLessThan(0.5)
  })
  it('turns by at most a full circle in total: up a face, over the top and down again is about 2 pi, never more', () => {
    // a line that climbs a whole front face and goes over turns about 90 degrees four times; a loop would add more
    let worst = 0
    for (const line of solved.traced) worst = Math.max(worst, turning(line))
    expect(worst).toBeLessThan(2 * Math.PI)
  })
  it('stays out of the solid', () => {
    for (const line of solved.traced) {
      for (let n = 0; n < line.count; n++) expect(solved.sampler.isSolid(pointOf(line, n))).toBe(false)
    }
  })
})
