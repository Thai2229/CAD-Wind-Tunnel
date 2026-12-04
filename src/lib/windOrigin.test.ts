import { describe, expect, it } from 'vitest'
import type { Vec3 } from './flowField'
import { windDirectionInModelFrame } from './windDirection'
import { SPHERE_RADIUS, pointOnSphere, windFromPoint } from './windOrigin'

const R = SPHERE_RADIUS
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180

function expectVec(a: Vec3, b: Vec3, digits = 9) {
  for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i]!, digits)
}

describe('SPHERE_RADIUS', () => {
  it('is 3', () => {
    expect(SPHERE_RADIUS).toBe(3)
  })
})

describe('pointOnSphere', () => {
  it.each([
    [0, 0, [-R, 0, 0]],
    [90, 0, [0, 0, -R]],
    [-90, 0, [0, 0, R]],
    [180, 0, [R, 0, 0]],
    [0, 90, [0, R, 0]],
    [0, -90, [0, -R, 0]],
  ] as [number, number, Vec3][])('azimuth %f, elevation %f gives %j', (az, el, expected) => {
    expectVec(pointOnSphere(az, el), expected)
  })
  it('is minus the wind direction times the radius', () => {
    for (const [az, el] of [[30, 20], [-120, -45], [200, 70]] as [number, number][]) {
      const w = windDirectionInModelFrame(az, el)
      expectVec(pointOnSphere(az, el, 2), [-2 * w[0], -2 * w[1], -2 * w[2]])
    }
  })
  it('always has length R, and a custom radius is honoured', () => {
    for (let az = -180; az <= 180; az += 20) {
      for (let el = -90; el <= 90; el += 20) {
        expect(Math.hypot(...pointOnSphere(az, el))).toBeCloseTo(R, 9)
        expect(Math.hypot(...pointOnSphere(az, el, 1.5))).toBeCloseTo(1.5, 9)
      }
    }
  })
})

describe('windFromPoint', () => {
  it('round-trips over a 20 degree grid, including negative angles and the +-180 wrap', () => {
    for (let az = -180; az <= 180; az += 20) {
      for (let el = -80; el <= 80; el += 20) {
        const r = windFromPoint(pointOnSphere(az, el))
        expect(r.elevationDeg).toBeCloseTo(el, 9)
        expect(Math.abs(wrap(r.azimuthDeg - az))).toBeLessThan(1e-9)
        expect(r.azimuthDeg).toBeGreaterThan(-180)
        expect(r.azimuthDeg).toBeLessThanOrEqual(180)
      }
    }
  })
  it('gives the same wind vector after a round trip, also at the poles', () => {
    for (let az = -180; az <= 180; az += 20) {
      for (let el = -90; el <= 90; el += 20) {
        const r = windFromPoint(pointOnSphere(az, el))
        expectVec(windDirectionInModelFrame(r.azimuthDeg, r.elevationDeg), windDirectionInModelFrame(az, el))
      }
    }
  })
  it('reports azimuth 180 (not -180) for the point on +x', () => {
    expect(windFromPoint([R, 0, 0]).azimuthDeg).toBe(180)
    expect(windFromPoint([-R, 0, 0]).azimuthDeg).toBeCloseTo(0, 12)
  })
  it('does not depend on the length of p', () => {
    for (const p of [[1, 2, 2], [-3, 0.5, 1], [0.2, -1, -0.4]] as Vec3[]) {
      const a = windFromPoint(p)
      const b = windFromPoint([p[0] * 3, p[1] * 3, p[2] * 3])
      expect(b.azimuthDeg).toBeCloseTo(a.azimuthDeg, 9)
      expect(b.elevationDeg).toBeCloseTo(a.elevationDeg, 9)
    }
  })
  it('agrees with windDirectionInModelFrame: the wind is -p/|p|', () => {
    for (const p of [[1, 2, 2], [-3, 0, 0], [0, 0, 3], [0.5, -1, 2], [0, 3, 0]] as Vec3[]) {
      const { azimuthDeg, elevationDeg } = windFromPoint(p)
      const w = windDirectionInModelFrame(azimuthDeg, elevationDeg)
      const l = Math.hypot(...p)
      expectVec(w, [-p[0] / l, -p[1] / l, -p[2] / l])
    }
  })
  it('keeps elevation in [-90, 90] and takes elevation positive for a point above the model', () => {
    expect(windFromPoint([0, 1, 1]).elevationDeg).toBeGreaterThan(0)
    expect(windFromPoint([0, -1, 1]).elevationDeg).toBeLessThan(0)
    for (const p of [[0, 5, 0], [0, -5, 0], [1, 1e-12, 1]] as Vec3[]) {
      const e = windFromPoint(p).elevationDeg
      expect(e).toBeGreaterThanOrEqual(-90)
      expect(e).toBeLessThanOrEqual(90)
    }
  })
  it('uses azimuth 0 at the poles', () => {
    expect(windFromPoint([0, R, 0])).toEqual({ azimuthDeg: 0, elevationDeg: 90 })
    expect(windFromPoint([0, -R, 0])).toEqual({ azimuthDeg: 0, elevationDeg: -90 })
    expect(windFromPoint([1e-12, R, -1e-12]).azimuthDeg).toBe(0)
  })
  it('returns 0, 0 for zero-length or non-finite input and never throws', () => {
    const bad: unknown[] = [
      [0, 0, 0],
      [NaN, 0, 0],
      [0, Infinity, 0],
      [0, 0, -Infinity],
      [],
      undefined,
      null,
      'x',
      [1, 2],
    ]
    for (const p of bad) {
      expect(() => windFromPoint(p as Vec3)).not.toThrow()
      expect(windFromPoint(p as Vec3)).toEqual({ azimuthDeg: 0, elevationDeg: 0 })
    }
  })
})
