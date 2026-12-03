import { describe, expect, it } from 'vitest'
import { clipPolylineToSphere } from './sphereClip'

const R = 3
const line = (pts: number[][]) => new Float32Array(pts.flat())
const at = (a: { points: Float32Array }, n: number) => [a.points[n * 3]!, a.points[n * 3 + 1]!, a.points[n * 3 + 2]!]
const len = (p: number[]) => Math.hypot(p[0]!, p[1]!, p[2]!)

describe('clipPolylineToSphere', () => {
  it('trims a line through the centre to the sphere with exact endpoints on the surface', () => {
    const pts: number[][] = []
    for (let i = 0; i <= 17; i++) pts.push([-6 + 0.7 * i, 0, 0])
    const r = clipPolylineToSphere(line(pts), pts.length, R)
    expect(r.count).toBeGreaterThanOrEqual(3)
    expect(at(r, 0)[0]).toBeCloseTo(-3, 5)
    expect(at(r, r.count - 1)[0]).toBeCloseTo(3, 5)
    expect(len(at(r, 0))).toBeCloseTo(R, 5)
    expect(len(at(r, r.count - 1))).toBeCloseTo(R, 5)
    for (let n = 0; n < r.count; n++) expect(len(at(r, n))).toBeLessThanOrEqual(R + 1e-5)
    // the points in between are the original inside points, in order
    for (let n = 2; n < r.count - 1; n++) expect(at(r, n)[0]!).toBeGreaterThan(at(r, n - 1)[0]!)
  })
  it('keeps exactly the inside points plus the two interpolated ends', () => {
    const pts: number[][] = []
    for (let i = 0; i <= 17; i++) pts.push([-6 + 0.7 * i, 0, 0])
    const inside = pts.filter((p) => len(p) <= R).length
    const r = clipPolylineToSphere(line(pts), pts.length, R)
    expect(r.count).toBe(inside + 2)
  })
  it('interpolates onto the surface along a slanted segment', () => {
    const r = clipPolylineToSphere(line([[-5, 1, 0.5], [0, 1, 0.5], [5, 1, 0.5]]), 3, R)
    expect(r.count).toBe(3)
    expect(len(at(r, 0))).toBeCloseTo(R, 5)
    expect(len(at(r, 2))).toBeCloseTo(R, 5)
    expect(at(r, 0)[1]).toBeCloseTo(1, 5)
    expect(at(r, 0)[2]).toBeCloseTo(0.5, 5)
  })
  it('gives count 0 for a line entirely outside', () => {
    expect(clipPolylineToSphere(line([[5, 0, 0], [6, 0, 0], [7, 1, 0]]), 3, R).count).toBe(0)
    // a chord that misses the sphere between two outside points
    expect(clipPolylineToSphere(line([[-5, 4, 0], [5, 4, 0]]), 2, R).count).toBe(0)
  })
  it('leaves a line entirely inside unchanged, as a new array', () => {
    const input = line([[0, 0, 0], [0.5, 0.5, 0], [1, 1, 1], [-1, 0.2, 0.3]])
    const r = clipPolylineToSphere(input, 4, R)
    expect(r.count).toBe(4)
    expect(r.points).not.toBe(input)
    expect(Array.from(r.points.slice(0, 12))).toEqual(Array.from(input))
  })
  it('keeps the inside part of a line that starts inside and leaves, ending exactly on the surface', () => {
    const r = clipPolylineToSphere(line([[0, 0, 0], [1, 0, 0], [2, 0, 0], [4, 0, 0], [6, 0, 0]]), 5, R)
    expect(r.count).toBe(4)
    expect(Array.from(at(r, 0))).toEqual([0, 0, 0])
    expect(at(r, 3)[0]).toBeCloseTo(3, 5)
    expect(len(at(r, 3))).toBeCloseTo(R, 5)
  })
  it('keeps the part of a line that starts outside and ends inside, starting on the surface', () => {
    const r = clipPolylineToSphere(line([[-6, 0, 0], [-4, 0, 0], [-2, 0, 0], [0, 0, 0]]), 4, R)
    expect(r.count).toBe(3)
    expect(at(r, 0)[0]).toBeCloseTo(-3, 5)
    expect(Array.from(at(r, 2))).toEqual([0, 0, 0])
  })
  it('keeps only the first run when the line leaves and re-enters', () => {
    const r = clipPolylineToSphere(line([[0, 0, 0], [2, 0, 0], [4, 0, 0], [4, 4, 0], [1, 1, 0], [0, 0.5, 0]]), 6, R)
    expect(r.count).toBe(3)
    expect(at(r, 2)[0]).toBeGreaterThan(2)
    expect(at(r, 2)[0]).toBeLessThanOrEqual(3 + 1e-5)
    expect(len(at(r, 2))).toBeCloseTo(R, 5)
  })
  it('handles a line that enters, leaves and enters again with only the first run kept', () => {
    const r = clipPolylineToSphere(line([[-5, 0, 0], [-1, 0, 0], [1, 0, 0], [5, 0, 0], [5, 5, 0], [0, 1, 0]]), 6, R)
    expect(len(at(r, r.count - 1))).toBeCloseTo(R, 5)
    for (let n = 0; n < r.count; n++) expect(at(r, n)[1]).toBeCloseTo(0, 5)
  })
  it('handles count 0 and count 1', () => {
    expect(clipPolylineToSphere(new Float32Array(0), 0, R).count).toBe(0)
    expect(clipPolylineToSphere(line([[1, 0, 0]]), 1, R).count).toBe(1)
    expect(clipPolylineToSphere(line([[9, 0, 0]]), 1, R).count).toBe(0)
  })
  it('uses only the first count points', () => {
    const r = clipPolylineToSphere(line([[0, 0, 0], [1, 0, 0], [99, 0, 0]]), 2, R)
    expect(r.count).toBe(2)
  })
  it('lets a NaN point end the run without throwing', () => {
    const r = clipPolylineToSphere(line([[0, 0, 0], [1, 0, 0], [NaN, 0, 0], [0.5, 0, 0]]), 4, R)
    expect(r.count).toBe(2)
    for (let n = 0; n < r.count; n++) expect(at(r, n).every(Number.isFinite)).toBe(true)
  })
  it('treats a leading NaN point as outside', () => {
    const r = clipPolylineToSphere(line([[NaN, 0, 0], [0, 0, 0], [1, 0, 0]]), 3, R)
    expect(r.count).toBe(2)
    expect(Array.from(at(r, 0))).toEqual([0, 0, 0])
  })
  it('counts a point exactly on the surface as inside', () => {
    const r = clipPolylineToSphere(line([[0, 0, 0], [3, 0, 0], [6, 0, 0]]), 3, R)
    expect(r.count).toBeGreaterThanOrEqual(2)
    expect(at(r, 1)[0]).toBeCloseTo(3, 6)
    expect(at(r, r.count - 1)[0]).toBeCloseTo(3, 6)
  })
  it('works for another radius', () => {
    const r = clipPolylineToSphere(line([[-3, 0, 0], [0, 0, 0], [3, 0, 0]]), 3, 1)
    expect(r.count).toBe(3)
    expect(at(r, 0)[0]).toBeCloseTo(-1, 5)
    expect(at(r, 2)[0]).toBeCloseTo(1, 5)
  })
})
