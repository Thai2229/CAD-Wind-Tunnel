import { describe, expect, it } from 'vitest'
import { mergeMeshes, transformPositions } from './modelWorld'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const P = new Float32Array([1, 2, 3, -1, 0.5, 4, 0, 0, 0])

function apply(m: number[], x: number, y: number, z: number): number[] {
  return [
    m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
    m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
    m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
  ]
}

function expectArray(a: Float32Array, b: number[]) {
  expect(a.length).toBe(b.length)
  for (let i = 0; i < b.length; i++) expect(a[i]).toBeCloseTo(b[i]!, 5)
}

describe('transformPositions', () => {
  it('returns an equal copy for the identity, not the same array', () => {
    const r = transformPositions(P, IDENTITY)
    expect(r).not.toBe(P)
    expect(r).toBeInstanceOf(Float32Array)
    expect(Array.from(r)).toEqual(Array.from(P))
  })
  it('does not modify its input', () => {
    const copy = Array.from(P)
    transformPositions(P, [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 5, 5, 5, 1])
    expect(Array.from(P)).toEqual(copy)
  })
  it('translates using the last column (column-major elements 12 to 14)', () => {
    const m = [...IDENTITY]
    m[12] = 10
    m[13] = -2
    m[14] = 0.5
    expectArray(transformPositions(P, m), [11, 0, 3.5, 9, -1.5, 4.5, 10, -2, 0.5])
  })
  it('rotates 90 degrees about y like three.js (x axis goes to -z)', () => {
    const c = 0
    const s = 1
    const ry = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]
    expectArray(transformPositions(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), ry), [0, 0, -1, 0, 1, 0, 1, 0, 0])
  })
  it('scales per axis', () => {
    expectArray(transformPositions(P, [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 1]), [2, 6, 1.5, -2, 1.5, 2, 0, 0, 0])
  })
  it('matches a hand multiplication for a combined non-unit scale, rotation and translation', () => {
    const a = Math.PI / 6
    const cs = Math.cos(a)
    const sn = Math.sin(a)
    // M = T * Rz * S with S = diag(2, 0.5, 3), T = (1, -2, 3); column-major
    const m = [2 * cs, 2 * sn, 0, 0, -0.5 * sn, 0.5 * cs, 0, 0, 0, 0, 3, 0, 1, -2, 3, 1]
    const expected: number[] = []
    for (let i = 0; i < P.length; i += 3) expected.push(...apply(m, P[i]!, P[i + 1]!, P[i + 2]!))
    expectArray(transformPositions(P, m), expected)
  })
  it('accepts a typed array matrix and an empty position list', () => {
    expect(transformPositions(new Float32Array(0), new Float32Array(IDENTITY)).length).toBe(0)
    expectArray(transformPositions(P, new Float32Array(IDENTITY)), Array.from(P))
  })
})

describe('mergeMeshes', () => {
  const tri = (o: number) => new Float32Array([o, 0, 0, o + 1, 0, 0, o, 1, 0])

  it('concatenates positions and offsets indices by the vertices before each part', () => {
    const r = mergeMeshes([
      { positions: tri(0), indices: new Uint32Array([0, 1, 2]) },
      { positions: tri(5), indices: new Uint32Array([2, 1, 0]) },
      { positions: tri(9), indices: new Uint32Array([0, 2, 1]) },
    ])
    expect(r.positions.length).toBe(27)
    expect(Array.from(r.positions.slice(9, 12))).toEqual([5, 0, 0])
    expect(Array.from(r.indices!)).toEqual([0, 1, 2, 5, 4, 3, 6, 8, 7])
  })
  it('converts non-indexed parts to indexed when mixed with indexed ones', () => {
    const r = mergeMeshes([
      { positions: tri(0), indices: null },
      { positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) },
      { positions: tri(7), indices: null },
    ])
    expect(r.positions.length).toBe(9 + 12 + 9)
    expect(r.indices).not.toBeNull()
    expect(Array.from(r.indices!)).toEqual([0, 1, 2, 3, 4, 5, 3, 5, 6, 7, 8, 9])
  })
  it('keeps a merge of only non-indexed parts non-indexed', () => {
    const r = mergeMeshes([
      { positions: tri(0), indices: null },
      { positions: tri(3), indices: null },
    ])
    expect(r.indices).toBeNull()
    expect(r.positions.length).toBe(18)
  })
  it('handles an empty list and does not modify the inputs', () => {
    const e = mergeMeshes([])
    expect(e.positions.length).toBe(0)
    expect(e.indices === null || e.indices.length === 0).toBe(true)
    const idx = new Uint32Array([0, 1, 2])
    const pos = tri(0)
    mergeMeshes([
      { positions: pos, indices: idx },
      { positions: tri(1), indices: new Uint32Array([0, 1, 2]) },
    ])
    expect(Array.from(idx)).toEqual([0, 1, 2])
    expect(Array.from(pos)).toEqual(Array.from(tri(0)))
  })
  it('returns a copy for a single part', () => {
    const pos = tri(0)
    const r = mergeMeshes([{ positions: pos, indices: new Uint32Array([0, 1, 2]) }])
    expect(r.positions).not.toBe(pos)
    expect(Array.from(r.indices!)).toEqual([0, 1, 2])
  })
})
