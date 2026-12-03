import { describe, expect, it } from 'vitest'
import { clipLineToSphere } from './sphereClip'

const f = (...v: number[]) => new Float32Array(v)

describe('clipLineToSphere (a line with one value per point)', () => {
  it('keeps a line that is wholly inside, points and values unchanged', () => {
    const points = f(-1, 0, 0, 0, 1, 0, 1, 0, 1)
    const values = f(0.1, 0.5, 0.9)
    const out = clipLineToSphere(points, values, 3, 3)
    expect(out.count).toBe(3)
    expect(Array.from(out.points)).toEqual(Array.from(points))
    expect(Array.from(out.values)).toEqual(Array.from(values))
  })

  it('moves an end that leaves the sphere onto the surface and interpolates its value', () => {
    // from x = 2 (inside, value 0) to x = 4 (outside, value 1): leaves at x = 3, a half of the way
    const out = clipLineToSphere(f(2, 0, 0, 4, 0, 0), f(0, 1), 2, 3)
    expect(out.count).toBe(2)
    expect(out.points[3]).toBeCloseTo(3, 6)
    expect(out.values[1]).toBeCloseTo(0.5, 6)
    expect(out.values[0]).toBe(0)
  })

  it('moves an end that enters the sphere onto the surface and interpolates its value', () => {
    // from x = -4 (outside, value 0) to x = 0 (inside, value 1): enters at x = -3, a quarter of the way
    const out = clipLineToSphere(f(-4, 0, 0, 0, 0, 0), f(0, 1), 2, 3)
    expect(out.count).toBe(2)
    expect(out.points[0]).toBeCloseTo(-3, 6)
    expect(out.values[0]).toBeCloseTo(0.25, 6)
    expect(out.values[1]).toBe(1)
  })

  it('keeps one value per point, and every point on or inside the sphere', () => {
    const n = 40
    const points = new Float32Array(n * 3)
    const values = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      points[i * 3] = -5 + i * 0.25
      points[i * 3 + 1] = 0.5
      points[i * 3 + 2] = -0.3
      values[i] = i / (n - 1)
    }
    const out = clipLineToSphere(points, values, n, 3)
    expect(out.values.length).toBe(out.count)
    expect(out.points.length).toBe(out.count * 3)
    for (let i = 0; i < out.count; i++) {
      expect(Math.hypot(out.points[i * 3]!, out.points[i * 3 + 1]!, out.points[i * 3 + 2]!)).toBeLessThanOrEqual(3 + 1e-5)
    }
    // the value rises with x along this line, so it is non-decreasing in the output
    for (let i = 1; i < out.count; i++) expect(out.values[i]!).toBeGreaterThanOrEqual(out.values[i - 1]!)
  })

  it('cuts a chord out of a segment whose ends are both outside, with interpolated values', () => {
    const out = clipLineToSphere(f(-5, 0, 0, 5, 0, 0), f(0, 1), 2, 3)
    expect(out.count).toBe(2)
    expect(out.points[0]).toBeCloseTo(-3, 5)
    expect(out.points[3]).toBeCloseTo(3, 5)
    expect(out.values[0]).toBeCloseTo(0.2, 5)
    expect(out.values[1]).toBeCloseTo(0.8, 5)
  })

  it('keeps only the first run when a line leaves and comes back', () => {
    const out = clipLineToSphere(f(0, 0, 0, 5, 0, 0, 5, 1, 0, 0, 1, 0), f(0, 1, 2, 3), 4, 3)
    expect(out.count).toBe(2)
    expect(out.points[3]).toBeCloseTo(3, 5)
    expect(out.values[1]).toBeCloseTo(0.6, 5)
  })

  it('returns nothing for a line that misses the sphere, and for no points', () => {
    expect(clipLineToSphere(f(-5, 5, 0, 5, 5, 0), f(0, 1), 2, 3).count).toBe(0)
    expect(clipLineToSphere(f(), f(), 0, 3).count).toBe(0)
  })

  it('handles one point: kept inside or on the surface, dropped outside', () => {
    expect(clipLineToSphere(f(1, 0, 0), f(0.7), 1, 3).count).toBe(1)
    expect(clipLineToSphere(f(3, 0, 0), f(0.7), 1, 3).count).toBe(1)
    expect(clipLineToSphere(f(3.5, 0, 0), f(0.7), 1, 3).count).toBe(0)
  })

  it('reads only the first count points', () => {
    const out = clipLineToSphere(f(0, 0, 0, 1, 0, 0, 100, 100, 100), f(0, 1, 9), 2, 3)
    expect(out.count).toBe(2)
    expect(out.values.length).toBe(2)
  })

  it('stops at a point that is not a number instead of drawing across it', () => {
    const out = clipLineToSphere(f(0, 0, 0, 1, 0, 0, NaN, 0, 0, 2, 0, 0), f(0, 1, 2, 3), 4, 3)
    expect(out.count).toBe(2)
  })

  it('interpolates onto the surface along a slanted segment', () => {
    // from (0, 0, 0) to (6, 8, 0): leaves where the length is 3, a tenth of the way
    const out = clipLineToSphere(f(0, 0, 0, 6, 8, 0), f(0, 1), 2, 3)
    expect(out.points[3]).toBeCloseTo(1.8, 5)
    expect(out.points[4]).toBeCloseTo(2.4, 5)
    expect(out.values[1]).toBeCloseTo(0.3, 5)
  })

  it('works for another radius, and lets a leading NaN point be outside', () => {
    expect(clipLineToSphere(f(0, 0, 0, 5, 0, 0), f(0, 1), 2, 1).points[3]).toBeCloseTo(1, 5)
    const out = clipLineToSphere(f(NaN, 0, 0, 0, 0, 0, 1, 0, 0), f(0, 1, 2), 3, 3)
    expect(out.count).toBe(2)
    expect(out.points[0]).toBe(0)
  })

  it('keeps only the first run when the line leaves and enters again twice', () => {
    const out = clipLineToSphere(f(0, 0, 0, 5, 0, 0, 5, 1, 0, 0, 1, 0, 5, 1, 0, 0, 0, 0), f(0, 1, 2, 3, 4, 5), 6, 3)
    expect(out.count).toBe(2)
  })
})
