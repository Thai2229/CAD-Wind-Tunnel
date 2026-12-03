import { describe, expect, it } from 'vitest'
import { Euler, Group, Vector3 } from 'three'
import { modelPlacement } from './modelPlacement'
import { TURNTABLE_TOP } from './tunnel'
import { rotatedHalfExtents } from './windDirection'
import type { Vec3 } from './flowField'

const SIZE: Vec3 = [3, 1.2, 1.7]
const ANGLES: [number, number][] = [
  [0, 0], [90, 0], [-90, 0], [180, 0], [45, 0], [0, 90], [0, -90], [0, 30], [45, 45], [-120, 60], [200, -75], [33, 12],
]
const rad = (d: number) => (d * Math.PI) / 180

// the corners of the box in the loader's geometry coordinates: centred in x and z, standing on y = 0
function corners(size: Vec3): Vec3[] {
  const out: Vec3[] = []
  for (const x of [-size[0] / 2, size[0] / 2]) {
    for (const y of [0, size[1]]) {
      for (const z of [-size[2] / 2, size[2] / 2]) out.push([x, y, z])
    }
  }
  return out
}

function apply(m: number[], p: Vec3): Vec3 {
  return [
    m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!,
    m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!,
    m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!,
  ]
}

describe('modelPlacement', () => {
  it('at zero angles only lifts the model onto the turntable', () => {
    const p = modelPlacement(SIZE, 0, 0)
    expect(p.matrix).toHaveLength(16)
    const bottom = apply(p.matrix, [0, 0, 0])
    expect(bottom[0]).toBeCloseTo(0, 12)
    expect(bottom[1]).toBeCloseTo(TURNTABLE_TOP, 12)
    expect(bottom[2]).toBeCloseTo(0, 12)
    const corner = apply(p.matrix, [1, 1, 1])
    expect(corner[0]).toBeCloseTo(1, 12)
    expect(corner[1]).toBeCloseTo(TURNTABLE_TOP + 1, 12)
    expect(corner[2]).toBeCloseTo(1, 12)
    expect(p.rotation).toEqual([0, 0, 0])
  })
  it.each(ANGLES)('rests the rotated box on the turntable and centres it at azimuth %f, elevation %f', (az, el) => {
    const p = modelPlacement(SIZE, az, el)
    const world = corners(SIZE).map((c) => apply(p.matrix, c))
    const min = [0, 1, 2].map((a) => Math.min(...world.map((w) => w[a]!)))
    const max = [0, 1, 2].map((a) => Math.max(...world.map((w) => w[a]!)))
    expect(min[1]).toBeCloseTo(TURNTABLE_TOP, 9)
    expect((min[0]! + max[0]!) / 2).toBeCloseTo(0, 9)
    expect((min[2]! + max[2]!) / 2).toBeCloseTo(0, 9)
    const half = rotatedHalfExtents([SIZE[0] / 2, SIZE[1] / 2, SIZE[2] / 2], az, el)
    expect((max[0]! - min[0]!) / 2).toBeCloseTo(half[0], 9)
    expect((max[1]! - min[1]!) / 2).toBeCloseTo(half[1], 9)
    expect((max[2]! - min[2]!) / 2).toBeCloseTo(half[2], 9)
    expect(p.halfExtents[0]).toBeCloseTo(half[0], 9)
    expect(p.halfExtents[1]).toBeCloseTo(half[1], 9)
    expect(p.halfExtents[2]).toBeCloseTo(half[2], 9)
  })
  it.each(ANGLES)('matches the three.js scene graph the model is drawn with at %f, %f', (az, el) => {
    const p = modelPlacement(SIZE, az, el)
    // the same two nested groups ModelMesh renders
    const outer = new Group()
    outer.position.set(...p.position)
    outer.rotation.copy(new Euler(p.rotation[0], p.rotation[1], p.rotation[2], 'ZYX'))
    const inner = new Group()
    inner.position.set(...p.pivot)
    outer.add(inner)
    outer.updateMatrixWorld(true)
    for (const c of corners(SIZE)) {
      const drawn = new Vector3(...c).applyMatrix4(inner.matrixWorld)
      const solved = apply(p.matrix, c)
      expect(drawn.x).toBeCloseTo(solved[0], 9)
      expect(drawn.y).toBeCloseTo(solved[1], 9)
      expect(drawn.z).toBeCloseTo(solved[2], 9)
    }
    for (let i = 0; i < 16; i++) expect(inner.matrixWorld.elements[i]).toBeCloseTo(p.matrix[i]!, 9)
  })
  it('uses elevation about z and azimuth about y, in the order z after y', () => {
    const p = modelPlacement(SIZE, 30, 20)
    expect(p.rotation[0]).toBe(0)
    expect(p.rotation[1]).toBeCloseTo(rad(30), 12)
    expect(p.rotation[2]).toBeCloseTo(rad(20), 12)
  })
  it('is a rigid motion: the linear part is a rotation', () => {
    const p = modelPlacement(SIZE, 57, -23)
    const m = p.matrix
    const col = (c: number) => [m[c * 4]!, m[c * 4 + 1]!, m[c * 4 + 2]!]
    for (let c = 0; c < 3; c++) expect(Math.hypot(...col(c))).toBeCloseTo(1, 12)
    const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
    expect(dot(col(0), col(1))).toBeCloseTo(0, 12)
    expect(dot(col(0), col(2))).toBeCloseTo(0, 12)
    expect(dot(col(1), col(2))).toBeCloseTo(0, 12)
  })
  it('returns fresh arrays on every call and is deterministic', () => {
    const a = modelPlacement(SIZE, 10, 20)
    const b = modelPlacement(SIZE, 10, 20)
    expect(a.matrix).toEqual(b.matrix)
    expect(a.matrix).not.toBe(b.matrix)
    expect(a.position).not.toBe(b.position)
  })
  it('keeps a flat plate (zero height) finite and resting on the turntable', () => {
    const p = modelPlacement([2, 0, 1.4], 90, 0)
    const world = corners([2, 0, 1.4]).map((c) => apply(p.matrix, c))
    for (const w of world) expect(w.every(Number.isFinite)).toBe(true)
    expect(Math.min(...world.map((w) => w[1]!))).toBeCloseTo(TURNTABLE_TOP, 9)
  })
})
