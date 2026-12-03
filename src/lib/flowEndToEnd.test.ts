import { describe, expect, it } from 'vitest'
import { buildFlowBody, geometryParts, type MeshParts } from './flowBody'
import { FLOW_MAX_CELLS, flowSamplerFor, runFlowSolve } from './flowProtocol'
import { flowStress } from './stress'
import { streamlineSeeds } from './streamlineSeeds'
import { traceStreamline, type Streamline } from './streamTracer'
import { modelPlacement } from './modelPlacement'
import { MODEL_MAX_RADIUS, SECTION, TURNTABLE_TOP } from './tunnel'
import type { Vec3 } from './flowField'
import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from 'three'

// A box as the loader stores a model: centred in x and z, standing on y = 0. size[a] may be 0 for a flat plate.
function boxParts(size: Vec3): MeshParts {
  const v: number[] = []
  for (const x of [-size[0] / 2, size[0] / 2]) {
    for (const y of [0, size[1]]) {
      for (const z of [-size[2] / 2, size[2] / 2]) v.push(x, y, z)
    }
  }
  const quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]
  const idx: number[] = []
  for (const q of quads) idx.push(q[0]!, q[1]!, q[2]!, q[0]!, q[2]!, q[3]!)
  return [{ positions: new Float32Array(v), indices: new Uint32Array(idx) }]
}

function plateParts(width: number, height: number): MeshParts {
  // zero thickness in z, standing on y = 0
  const v = [-width / 2, 0, 0, width / 2, 0, 0, width / 2, height, 0, -width / 2, height, 0]
  return [{ positions: new Float32Array(v), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) }]
}

const BOUNDS = {
  min: [-SECTION.L / 2, 0, -SECTION.W / 2] as Vec3,
  max: [SECTION.L / 2, SECTION.H, SECTION.W / 2] as Vec3,
}

function solve(parts: MeshParts, size: Vec3, az: number, el: number, maxCells = 50_000) {
  const body = buildFlowBody(parts, size, az, el)
  const field = runFlowSolve({ positions: body.positions, indices: body.indices, maxCells })
  const sampler = flowSamplerFor(field)
  const placement = modelPlacement(size, az, el)
  const centre: Vec3 = [0, placement.position[1], 0]
  const seeds = streamlineSeeds(SECTION, { center: centre, halfExtents: placement.halfExtents }, 160)
  const lines = seeds.map((seed) => traceStreamline(sampler, seed, { step: 0.1, maxSteps: 500, bounds: BOUNDS }))
  return { field, sampler, placement, centre, seeds, lines }
}

function pointOf(l: Streamline, n: number): Vec3 {
  return [l.points[n * 3]!, l.points[n * 3 + 1]!, l.points[n * 3 + 2]!]
}

// Is the world point inside the box (in geometry coordinates [-s/2, s/2] x [0, sy] x [-s/2, s/2]) once the placement is undone?
function insideBox(matrix: number[], size: Vec3, p: Vec3, shrink: number): boolean {
  // matrix is a rigid motion, so the inverse is the transpose of the rotation
  const d: Vec3 = [p[0] - matrix[12]!, p[1] - matrix[13]!, p[2] - matrix[14]!]
  const g: Vec3 = [
    matrix[0]! * d[0] + matrix[1]! * d[1] + matrix[2]! * d[2],
    matrix[4]! * d[0] + matrix[5]! * d[1] + matrix[6]! * d[2],
    matrix[8]! * d[0] + matrix[9]! * d[1] + matrix[10]! * d[2],
  ]
  return (
    Math.abs(g[0]) < size[0] / 2 - shrink && g[1] > shrink && g[1] < size[1] - shrink && Math.abs(g[2]) < size[2] / 2 - shrink
  )
}

const CUBE = (MODEL_MAX_RADIUS / Math.sqrt(3)) * 2
const CUBE_SIZE: Vec3 = [CUBE, CUBE, CUBE]

describe('whole pipeline: the loader scale of a 10 mm cube', () => {
  it('has a cube side below the tunnel width and height', () => {
    expect(CUBE).toBeGreaterThan(1.5)
    expect(CUBE).toBeLessThan(2.5)
  })
})

describe.each([
  ['head on', 0],
  ['turned 45 degrees', 45],
])('whole pipeline: a cube, %s', (_name, azimuth) => {
  const run = solve(boxParts(CUBE_SIZE), CUBE_SIZE, azimuth, 0)

  it('solves on a grid close to the budget and marks the cube as solid', () => {
    const cells = run.field.grid.nx * run.field.grid.ny * run.field.grid.nz
    expect(cells).toBeLessThanOrEqual(50_000)
    expect(cells).toBeGreaterThan(30_000)
    let solid = 0
    for (const v of run.field.solid) solid += v
    const volume = CUBE ** 3 / run.field.grid.cell ** 3
    expect(solid).toBeGreaterThan(volume * 0.8)
    expect(solid).toBeLessThan(volume * 1.6)
    expect(run.field.converged).toBe(true)
  })
  it('never lets a traced point inside the cube (to within a quarter of a cell of its surface)', () => {
    let points = 0
    for (const line of run.lines) {
      for (let n = 0; n < line.count; n++) {
        const p = pointOf(line, n)
        expect(insideBox(run.placement.matrix, CUBE_SIZE, p, 0)).toBe(false)
        points++
      }
    }
    expect(run.lines.filter((l) => l.count > 5).length).toBeGreaterThan(60)
    expect(points).toBeGreaterThan(3000)
  })
  it('wraps lines around the body: lines that pass it bend by more than a tenth of its size', () => {
    const half = run.placement.halfExtents
    let wrapped = 0
    for (let s = 0; s < run.seeds.length; s++) {
      const line = run.lines[s]!
      const seed = run.seeds[s]!
      const inShadow = Math.abs(seed[1] - run.centre[1]) < half[1] * 0.95 && Math.abs(seed[2]) < half[2] * 0.95
      const pastBody = line.count > 0 && pointOf(line, line.count - 1)[0] > half[0] + 0.1
      if (!inShadow || !pastBody) continue
      let deviation = 0
      for (let n = 0; n < line.count; n++) {
        const p = pointOf(line, n)
        deviation = Math.max(deviation, Math.hypot(p[1] - seed[1], p[2] - seed[2]))
      }
      if (deviation > CUBE * 0.1) wrapped++
    }
    expect(wrapped).toBeGreaterThan(5)
  })
  it('either stops the central line in front of the body or sends it around, never into it', () => {
    const central = run.seeds.findIndex((s) => Math.abs(s[1] - run.centre[1]) < 1e-6 && Math.abs(s[2]) < 1e-6)
    expect(central).toBeGreaterThanOrEqual(0)
    const line = run.lines[central]!
    expect(line.count).toBeGreaterThan(10)
    const lastX = pointOf(line, line.count - 1)[0]
    const half = run.placement.halfExtents
    const stoppedInFront = lastX < 0 && lastX > -half[0] - 0.5
    const wentAround = lastX > half[0]
    expect(stoppedInFront || wentAround).toBe(true)
  })
  it('shows high stress close to the front face and low stress far upstream', () => {
    const half = run.placement.halfExtents
    const near: Vec3 = [-half[0] - run.field.grid.cell * 0.5, run.centre[1], 0]
    const far: Vec3 = [-7, run.centre[1], 0]
    // the cube blocks about a quarter of the section, so the air is a little slowed even 7 units upstream
    expect(flowStress(run.sampler.speedRatio(near))).toBeGreaterThan(0.5)
    expect(flowStress(run.sampler.speedRatio(far))).toBeLessThan(0.2)
    expect(flowStress(run.sampler.speedRatio(far))).toBeLessThan(flowStress(run.sampler.speedRatio(near)) / 3)
  })
})

describe('whole pipeline: a flat plate broadside to the wind', () => {
  const size: Vec3 = [1.8, 1.4, 0]
  // azimuth 90 turns the plate (in the x-y plane) into the y-z plane, facing the wind
  const run = solve(plateParts(1.8, 1.4), size, 90, 0)

  it('lets no line cross the plate: x = 0 inside the plate rectangle is never crossed', () => {
    const yLow = TURNTABLE_TOP
    const yHigh = TURNTABLE_TOP + 1.4
    for (const line of run.lines) {
      for (let n = 1; n < line.count; n++) {
        const a = pointOf(line, n - 1)
        const b = pointOf(line, n)
        if ((a[0] < 0) !== (b[0] < 0)) {
          const t = a[0] / (a[0] - b[0])
          const y = a[1] + (b[1] - a[1]) * t
          const z = a[2] + (b[2] - a[2]) * t
          const onPlate = y > yLow && y < yHigh && Math.abs(z) < 0.9
          expect(onPlate).toBe(false)
        }
      }
    }
  })
  it('bends the lines around its edges and stagnates in front of it', () => {
    let bent = 0
    for (let s = 0; s < run.seeds.length; s++) {
      const line = run.lines[s]!
      const seed = run.seeds[s]!
      if (line.count === 0 || pointOf(line, line.count - 1)[0] < 1) continue
      let deviation = 0
      for (let n = 0; n < line.count; n++) deviation = Math.max(deviation, Math.hypot(pointOf(line, n)[1] - seed[1], pointOf(line, n)[2] - seed[2]))
      if (deviation > 0.15) bent++
    }
    expect(bent).toBeGreaterThan(3)
    const front: Vec3 = [-run.field.grid.cell * 1.2, run.centre[1], 0]
    expect(flowStress(run.sampler.speedRatio(front))).toBeGreaterThan(0.5)
    expect(flowStress(run.sampler.speedRatio([-7, run.centre[1], 0]))).toBeLessThan(0.2)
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
  ['a cube head on', boxParts(CUBE_SIZE), CUBE_SIZE, 0],
  ['a cube turned 45 degrees', boxParts(CUBE_SIZE), CUBE_SIZE, 45],
  ['a flat plate broadside', plateParts(1.8, 1.4), [1.8, 1.4, 0] as Vec3, 90],
])('smooth lines on the browser grid: %s', (_name, parts, size, azimuth) => {
  const run = solve(parts, size, azimuth, 0, FLOW_MAX_CELLS)

  it('never runs backwards in x by more than one cell in total', () => {
    let worst = 0
    for (const line of run.lines) worst = Math.max(worst, backtrack(line))
    expect(worst).toBeLessThanOrEqual(run.field.grid.cell)
  })
  it('never turns by more than 0.5 radians in one 0.1 step: no tight curls (bend radius of at least 0.2, 1.5 cells)', () => {
    let worst = 0
    for (const line of run.lines) worst = Math.max(worst, sharpestTurn(line))
    expect(worst).toBeLessThan(0.5)
  })
  it('turns by at most a full circle in total: up a face, over the top and down again is about 2 pi, never more', () => {
    // a line that climbs a whole front face and goes over turns about 90 degrees four times; a loop would add more
    let worst = 0
    for (const line of run.lines) worst = Math.max(worst, turning(line))
    expect(worst).toBeLessThan(2 * Math.PI)
  })
  it('stays out of the solid', () => {
    for (const line of run.lines) {
      for (let n = 0; n < line.count; n++) expect(run.sampler.isSolid(pointOf(line, n))).toBe(false)
    }
  })
})
