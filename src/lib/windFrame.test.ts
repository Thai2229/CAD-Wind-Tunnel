import { describe, expect, it } from 'vitest'
import { Euler, Matrix4 } from 'three'
import { windDirectionInModelFrame } from './windDirection'
import { toModelFrame, toWindFrame, windRotation } from './windFrame'

const angles: [number, number][] = []
for (let i = 0; i < 200; i++) angles.push([Math.sin(i * 12.9898) * 360, Math.sin(i * 78.233) * 90])

function mul(r: number[], v: number[]): number[] {
  return [
    r[0]! * v[0]! + r[1]! * v[1]! + r[2]! * v[2]!,
    r[3]! * v[0]! + r[4]! * v[1]! + r[5]! * v[2]!,
    r[6]! * v[0]! + r[7]! * v[1]! + r[8]! * v[2]!,
  ]
}

describe('windRotation', () => {
  it('is the identity at zero angles', () => {
    const r = windRotation(0, 0)
    const id = [1, 0, 0, 0, 1, 0, 0, 0, 1]
    for (let i = 0; i < 9; i++) expect(r[i]).toBeCloseTo(id[i]!, 12)
  })
  it('has nine numbers and is orthonormal with determinant +1', () => {
    for (const [az, el] of angles) {
      const r = windRotation(az, el)
      expect(r).toHaveLength(9)
      for (let a = 0; a < 3; a++) {
        for (let b = 0; b < 3; b++) {
          const dot = r[a * 3]! * r[b * 3]! + r[a * 3 + 1]! * r[b * 3 + 1]! + r[a * 3 + 2]! * r[b * 3 + 2]!
          expect(dot).toBeCloseTo(a === b ? 1 : 0, 9)
        }
      }
      const det =
        r[0]! * (r[4]! * r[8]! - r[5]! * r[7]!) - r[1]! * (r[3]! * r[8]! - r[5]! * r[6]!) + r[2]! * (r[3]! * r[7]! - r[4]! * r[6]!)
      expect(det).toBeCloseTo(1, 9)
    }
  })
  it('takes the model-frame wind direction to exactly +x (the core invariant)', () => {
    for (const [az, el] of angles) {
      const v = mul(windRotation(az, el), windDirectionInModelFrame(az, el))
      expect(v[0]).toBeCloseTo(1, 12)
      expect(v[1]).toBeCloseTo(0, 12)
      expect(v[2]).toBeCloseTo(0, 12)
    }
  })
  it('is the same rotation as three.js Euler (0, azimuth, elevation, ZYX) (row-major here, column-major there)', () => {
    for (const [az, el] of angles.slice(0, 12)) {
      const r = windRotation(az, el)
      const m = new Matrix4().makeRotationFromEuler(new Euler(0, (az * Math.PI) / 180, (el * Math.PI) / 180, 'ZYX')).elements
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) expect(r[row * 3 + col]).toBeCloseTo(m[col * 4 + row]!, 12)
      }
    }
  })
})

describe('toWindFrame and toModelFrame', () => {
  const pts = new Float32Array([1, 2, 3, -1, 0.5, 4, 0, 0, 0, 2, -2, 2])

  it('round-trips, in both orders', () => {
    for (const [az, el] of angles.slice(0, 30)) {
      const r = windRotation(az, el)
      const back = toModelFrame(toWindFrame(pts, r), r)
      const again = toWindFrame(toModelFrame(pts, r), r)
      for (let i = 0; i < pts.length; i++) {
        expect(back[i]).toBeCloseTo(pts[i]!, 4)
        expect(again[i]).toBeCloseTo(pts[i]!, 4)
      }
    }
  })
  it('maps +x in the wind frame to the wind direction in the model frame', () => {
    for (const [az, el] of angles.slice(0, 40)) {
      const out = toModelFrame(new Float32Array([1, 0, 0]), windRotation(az, el))
      const w = windDirectionInModelFrame(az, el)
      for (let i = 0; i < 3; i++) expect(out[i]).toBeCloseTo(w[i]!, 5)
    }
  })
  it('maps the model-frame wind direction to +x', () => {
    const [az, el] = [37, -22]
    const w = windDirectionInModelFrame(az, el)
    const out = toWindFrame(new Float32Array(w), windRotation(az, el))
    expect(out[0]).toBeCloseTo(1, 5)
    expect(out[1]).toBeCloseTo(0, 5)
    expect(out[2]).toBeCloseTo(0, 5)
  })
  it('preserves lengths', () => {
    const r = windRotation(70, 33)
    const out = toModelFrame(pts, r)
    for (let i = 0; i < pts.length; i += 3) {
      expect(Math.hypot(out[i]!, out[i + 1]!, out[i + 2]!)).toBeCloseTo(Math.hypot(pts[i]!, pts[i + 1]!, pts[i + 2]!), 4)
    }
  })
  it('returns a new array of the same length without out, and does not modify the input', () => {
    const copy = Array.from(pts)
    const out = toModelFrame(pts, windRotation(10, 20))
    expect(out).not.toBe(pts)
    expect(out).toBeInstanceOf(Float32Array)
    expect(out.length).toBe(pts.length)
    toWindFrame(pts, windRotation(10, 20))
    expect(Array.from(pts)).toEqual(copy)
  })
  it('writes into out in place and returns it', () => {
    const r = windRotation(40, 15)
    const expectedModel = toModelFrame(pts, r)
    const expectedWind = toWindFrame(pts, r)
    const outA = new Float32Array(pts.length)
    const outB = new Float32Array(pts.length)
    expect(toModelFrame(pts, r, outA)).toBe(outA)
    expect(toWindFrame(pts, r, outB)).toBe(outB)
    expect(Array.from(outA)).toEqual(Array.from(expectedModel))
    expect(Array.from(outB)).toEqual(Array.from(expectedWind))
  })
  it('handles empty arrays', () => {
    expect(toModelFrame(new Float32Array(0), windRotation(10, 10)).length).toBe(0)
    expect(toWindFrame(new Float32Array(0), windRotation(10, 10)).length).toBe(0)
  })
})
