import { describe, expect, it } from 'vitest'
import { frontalAreaFromBox } from './aero'
import type { Vec3 } from './flowField'
import {
  frontalAreaFromBoxRotation,
  lengthAlongWind,
  rotatedHalfExtents,
  windDirectionInModelFrame,
} from './windDirection'

const rad = (d: number) => (d * Math.PI) / 180

// R = Rz(pitch) * Ry(yaw), three.js conventions, plain arrays
function rotation(yawDeg: number, pitchDeg: number): number[][] {
  const a = rad(yawDeg)
  const b = rad(pitchDeg)
  const ry = [
    [Math.cos(a), 0, Math.sin(a)],
    [0, 1, 0],
    [-Math.sin(a), 0, Math.cos(a)],
  ]
  const rz = [
    [Math.cos(b), -Math.sin(b), 0],
    [Math.sin(b), Math.cos(b), 0],
    [0, 0, 1],
  ]
  const r: number[][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < 3; k++) r[i]![j]! += rz[i]![k]! * ry[k]![j]!
    }
  }
  return r
}

// 200 random-ish angle pairs
const grid: [number, number][] = []
for (let i = 0; i < 200; i++) {
  grid.push([Math.sin(i * 12.9898) * 360, Math.sin(i * 78.233) * 90])
}

function expectVec(a: Vec3, b: Vec3, digits = 9) {
  expect(a[0]).toBeCloseTo(b[0], digits)
  expect(a[1]).toBeCloseTo(b[1], digits)
  expect(a[2]).toBeCloseTo(b[2], digits)
}

describe('windDirectionInModelFrame', () => {
  it.each([
    [0, 0, [1, 0, 0]],
    [90, 0, [0, 0, 1]],
    [-90, 0, [0, 0, -1]],
    [180, 0, [-1, 0, 0]],
    [0, 90, [0, -1, 0]],
    [0, -90, [0, 1, 0]],
  ] as [number, number, Vec3][])('azimuth %f, elevation %f gives %j', (az, el, expected) => {
    expectVec(windDirectionInModelFrame(az, el), expected)
  })

  it('is always unit length', () => {
    for (const [az, el] of grid) {
      const w = windDirectionInModelFrame(az, el)
      expect(Math.hypot(...w)).toBeCloseTo(1, 12)
    }
  })

  it('is periodic in azimuth', () => {
    for (const [az, el] of grid) {
      expectVec(windDirectionInModelFrame(az + 360, el), windDirectionInModelFrame(az, el), 9)
    }
  })

  it('equals R^T * [1,0,0] (first row of R) with yaw = azimuth and pitch = elevation', () => {
    for (const [az, el] of grid) {
      const r = rotation(az, el)
      expectVec(windDirectionInModelFrame(az, el), [r[0]![0]!, r[0]![1]!, r[0]![2]!], 9)
    }
  })

  it('has y negative for positive elevation (wind from above)', () => {
    expect(windDirectionInModelFrame(0, 30)[1]).toBeLessThan(0)
  })
})

describe('rotatedHalfExtents', () => {
  const half: Vec3 = [2, 1, 0.5]

  it('returns the input for zero angles', () => {
    expectVec(rotatedHalfExtents(half, 0, 0), half)
  })
  it('swaps x and z at yaw 90', () => {
    expectVec(rotatedHalfExtents(half, 90, 0), [0.5, 1, 2])
  })
  it('swaps x and y at pitch 90', () => {
    expectVec(rotatedHalfExtents(half, 0, 90), [1, 2, 0.5])
  })
  it('gives (2+1)/sqrt2 for x at yaw 45 of [2,1,1]', () => {
    const r = rotatedHalfExtents([2, 1, 1], 45, 0)
    expect(r[0]).toBeCloseTo(3 / Math.SQRT2, 9)
    expect(r[1]).toBeCloseTo(1, 9)
    expect(r[2]).toBeCloseTo(3 / Math.SQRT2, 9)
  })
  it('matches the sum of |R_ij| half_j', () => {
    for (const [yaw, pitch] of grid.slice(0, 40)) {
      const r = rotation(yaw, pitch)
      const expected = r.map((row) => Math.abs(row[0]!) * half[0] + Math.abs(row[1]!) * half[1] + Math.abs(row[2]!) * half[2])
      expectVec(rotatedHalfExtents(half, yaw, pitch), expected as Vec3, 9)
    }
  })
  it('is symmetric in the sign of each angle', () => {
    for (const [yaw, pitch] of grid.slice(0, 40)) {
      expectVec(rotatedHalfExtents(half, -yaw, pitch), rotatedHalfExtents(half, yaw, pitch), 9)
      expectVec(rotatedHalfExtents(half, yaw, -pitch), rotatedHalfExtents(half, yaw, pitch), 9)
    }
  })
  it('is non-negative and never exceeds the box diagonal', () => {
    const diagonal = Math.hypot(...half)
    for (const [yaw, pitch] of grid) {
      const r = rotatedHalfExtents(half, yaw, pitch)
      for (const c of r) {
        expect(c).toBeGreaterThanOrEqual(0)
        expect(c).toBeLessThanOrEqual(diagonal + 1e-9)
      }
    }
  })
})

describe('frontalAreaFromBoxRotation', () => {
  const size: Vec3 = [4, 2, 3]

  it('is size.y * size.z at zero angles', () => {
    expect(frontalAreaFromBoxRotation(size, 0, 0)).toBeCloseTo(6, 9)
  })
  it('is size.y * size.x at yaw 90', () => {
    expect(frontalAreaFromBoxRotation(size, 90, 0)).toBeCloseTo(8, 9)
  })
  it('is size.x * size.z at pitch 90', () => {
    expect(frontalAreaFromBoxRotation(size, 0, 90)).toBeCloseTo(12, 9)
  })
  it('agrees with frontalAreaFromBox for pitch 0 over a grid of yaw values', () => {
    for (let yaw = -360; yaw <= 360; yaw += 7.5) {
      expect(frontalAreaFromBoxRotation(size, yaw, 0)).toBeCloseTo(frontalAreaFromBox(size, yaw), 9)
    }
  })
  it('is periodic by 180 degrees in both angles', () => {
    for (const [yaw, pitch] of grid.slice(0, 40)) {
      const a = frontalAreaFromBoxRotation(size, yaw, pitch)
      expect(frontalAreaFromBoxRotation(size, yaw + 180, pitch)).toBeCloseTo(a, 9)
      expect(frontalAreaFromBoxRotation(size, yaw, pitch + 180)).toBeCloseTo(a, 9)
    }
  })
  it('stays between the smallest face area and the root of the summed squared face areas', () => {
    const faces = [size[1] * size[2], size[0] * size[2], size[0] * size[1]]
    const lo = Math.min(...faces)
    const hi = Math.hypot(...faces)
    for (const [yaw, pitch] of grid) {
      const a = frontalAreaFromBoxRotation(size, yaw, pitch)
      expect(a).toBeGreaterThanOrEqual(lo - 1e-9)
      expect(a).toBeLessThanOrEqual(hi + 1e-9)
    }
  })
  it('is finite for a zero-height box', () => {
    for (const [yaw, pitch] of grid.slice(0, 40)) {
      const a = frontalAreaFromBoxRotation([4, 0, 3], yaw, pitch)
      expect(Number.isFinite(a)).toBe(true)
      expect(a).toBeGreaterThanOrEqual(0)
    }
    expect(frontalAreaFromBoxRotation([4, 0, 3], 0, 0)).toBe(0)
  })
})

describe('lengthAlongWind', () => {
  const size: Vec3 = [4, 2, 3]

  it('returns the matching size for axis winds', () => {
    expect(lengthAlongWind(size, [1, 0, 0])).toBeCloseTo(4, 12)
    expect(lengthAlongWind(size, [0, 1, 0])).toBeCloseTo(2, 12)
    expect(lengthAlongWind(size, [0, 0, -1])).toBeCloseTo(3, 12)
  })
  it('handles the normalised diagonal', () => {
    const k = 1 / Math.sqrt(3)
    expect(lengthAlongWind(size, [k, -k, k])).toBeCloseTo((4 + 2 + 3) * k, 12)
  })
  it('normalises a non-unit wind first', () => {
    expect(lengthAlongWind(size, [5, 0, 0])).toBeCloseTo(4, 12)
    expect(lengthAlongWind(size, [3, 4, 0])).toBeCloseTo((4 * 3 + 2 * 4) / 5, 12)
  })
  it('returns 0 for a zero wind vector without NaN', () => {
    const l = lengthAlongWind(size, [0, 0, 0])
    expect(Number.isNaN(l)).toBe(false)
    expect(l).toBe(0)
  })
})
