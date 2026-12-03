import { describe, expect, it } from 'vitest'
import { voxelizeMesh } from './voxelize'
import type { VoxelGrid } from './voxelGrid'

const idx = (g: VoxelGrid, i: number, j: number, k: number) => i + g.nx * (j + g.ny * k)
const count = (a: Uint8Array) => a.reduce((s, v) => s + v, 0)

// 64^3 cells of 0.025 covering [-0.8, 0.8]^3
const FINE: VoxelGrid = { nx: 64, ny: 64, nz: 64, cell: 0.025, origin: [-0.8, -0.8, -0.8] }
const cellAt = (g: VoxelGrid, x: number, y: number, z: number): number =>
  idx(g, Math.floor((x - g.origin[0]) / g.cell), Math.floor((y - g.origin[1]) / g.cell), Math.floor((z - g.origin[2]) / g.cell))

// Axis-aligned box as 12 triangles. withTop = false leaves out the +y face.
function box(h: number, withTop = true, c: [number, number, number] = [0, 0, 0]) {
  const v: number[] = []
  for (const x of [-h, h]) {
    for (const y of [-h, h]) {
      for (const z of [-h, h]) v.push(c[0] + x, c[1] + y, c[2] + z)
    }
  }
  // vertex index = 4*(x>0) + 2*(y>0) + (z>0)
  const quads = [
    [0, 1, 3, 2], // -x
    [4, 6, 7, 5], // +x
    [0, 4, 5, 1], // -y
    [2, 3, 7, 6], // +y (top)
    [0, 2, 6, 4], // -z
    [1, 5, 7, 3], // +z
  ]
  const idxs: number[] = []
  quads.forEach((q, n) => {
    if (n === 3 && !withTop) return
    idxs.push(q[0]!, q[1]!, q[2]!, q[0]!, q[2]!, q[3]!)
  })
  return { positions: new Float32Array(v), indices: new Uint32Array(idxs) }
}

function soup(positions: Float32Array, indices: Uint32Array): Float32Array {
  const out = new Float32Array(indices.length * 3)
  indices.forEach((vi, n) => {
    out[n * 3] = positions[vi * 3]!
    out[n * 3 + 1] = positions[vi * 3 + 1]!
    out[n * 3 + 2] = positions[vi * 3 + 2]!
  })
  return out
}

function icosphere(r: number, levels: number) {
  const t = (1 + Math.sqrt(5)) / 2
  let verts: number[][] = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map((p) => {
    const l = Math.hypot(p[0]!, p[1]!, p[2]!)
    return [(p[0]! / l) * r, (p[1]! / l) * r, (p[2]! / l) * r]
  })
  let faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ]
  for (let n = 0; n < levels; n++) {
    const cache = new Map<string, number>()
    const mid = (a: number, b: number): number => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`
      const hit = cache.get(key)
      if (hit !== undefined) return hit
      const m = [(verts[a]![0]! + verts[b]![0]!) / 2, (verts[a]![1]! + verts[b]![1]!) / 2, (verts[a]![2]! + verts[b]![2]!) / 2]
      const l = Math.hypot(m[0]!, m[1]!, m[2]!)
      verts.push([(m[0]! / l) * r, (m[1]! / l) * r, (m[2]! / l) * r])
      cache.set(key, verts.length - 1)
      return verts.length - 1
    }
    const next: number[][] = []
    for (const [a, b, c] of faces) {
      const ab = mid(a!, b!)
      const bc = mid(b!, c!)
      const ca = mid(c!, a!)
      next.push([a!, ab, ca], [b!, bc, ab], [c!, ca, bc], [ab, bc, ca])
    }
    faces = next
  }
  verts = verts.slice()
  return { positions: new Float32Array(verts.flat()), indices: new Uint32Array(faces.flat()) }
}

describe('voxelizeMesh, closed shells', () => {
  // faces sit in the middle of a cell, so the marked shell adds about one cell per side
  const cube = box(0.5125)
  const volumeCells = (2 * 0.5125) ** 3 / FINE.cell ** 3

  it('fills a closed cube, interior included', () => {
    const solid = voxelizeMesh(cube.positions, cube.indices, FINE)
    expect(solid.length).toBe(FINE.nx * FINE.ny * FINE.nz)
    expect(solid[cellAt(FINE, 0, 0, 0)]).toBe(1)
    expect(solid[cellAt(FINE, 0.45, 0.1, -0.2)]).toBe(1)
    expect(solid[cellAt(FINE, 0.6, 0, 0)]).toBe(0)
    expect(solid[cellAt(FINE, 0, -0.6, 0)]).toBe(0)
    expect(solid[cellAt(FINE, 0, 0, 0.7)]).toBe(0)
    const n = count(solid)
    expect(n).toBeGreaterThan(volumeCells * 0.85)
    expect(n).toBeLessThan(volumeCells * 1.15)
  })
  it('only contains 0 and 1', () => {
    const solid = voxelizeMesh(cube.positions, cube.indices, FINE)
    for (const v of solid) expect(v === 0 || v === 1).toBe(true)
  })
  it('gives the same result for an indexed mesh and a triangle soup', () => {
    const a = voxelizeMesh(cube.positions, cube.indices, FINE)
    const b = voxelizeMesh(soup(cube.positions, cube.indices), null, FINE)
    expect(Array.from(b)).toEqual(Array.from(a))
  })
  it('fills an icosphere', () => {
    const s = icosphere(0.5, 2)
    const solid = voxelizeMesh(s.positions, s.indices, FINE)
    const volume = ((4 / 3) * Math.PI * 0.5 ** 3) / FINE.cell ** 3
    expect(solid[cellAt(FINE, 0, 0, 0)]).toBe(1)
    expect(solid[cellAt(FINE, 0.3, 0.2, 0.1)]).toBe(1)
    expect(solid[cellAt(FINE, 0.6, 0, 0)]).toBe(0)
    expect(solid[cellAt(FINE, 0.4, 0.4, 0.4)]).toBe(0)
    expect(count(solid)).toBeGreaterThan(volume * 0.9)
    expect(count(solid)).toBeLessThan(volume * 1.3)
  })
  it('is deterministic and does not modify its input', () => {
    const copy = Array.from(cube.positions)
    const a = voxelizeMesh(cube.positions, cube.indices, FINE)
    const b = voxelizeMesh(cube.positions, cube.indices, FINE)
    expect(Array.from(a)).toEqual(Array.from(b))
    expect(Array.from(cube.positions)).toEqual(copy)
  })
  it('fills a body that is off centre', () => {
    const m = box(0.2, true, [0.3, -0.2, 0.25])
    const solid = voxelizeMesh(m.positions, m.indices, FINE)
    expect(solid[cellAt(FINE, 0.3, -0.2, 0.25)]).toBe(1)
    expect(solid[cellAt(FINE, 0, 0, 0)]).toBe(0)
  })
})

describe('voxelizeMesh, open and odd meshes', () => {
  it('leaks through an open box: the wall cells are solid but the inside is not filled', () => {
    const open = box(0.5125, false)
    const solid = voxelizeMesh(open.positions, open.indices, FINE)
    expect(solid[cellAt(FINE, 0, 0, 0)]).toBe(0)
    expect(solid[cellAt(FINE, 0, -0.2, 0.1)]).toBe(0)
    expect(solid[cellAt(FINE, 0.5125, 0, 0)]).toBe(1)
    expect(solid[cellAt(FINE, 0, -0.5125, 0)]).toBe(1)
    expect(solid[cellAt(FINE, 0, 0, -0.5125)]).toBe(1)
    const closed = box(0.5125)
    expect(count(solid)).toBeLessThan(count(voxelizeMesh(closed.positions, closed.indices, FINE)) / 2)
  })
  it('gives all zeros for an empty mesh', () => {
    const solid = voxelizeMesh(new Float32Array(0), new Uint32Array(0), FINE)
    expect(solid.length).toBe(FINE.nx * FINE.ny * FINE.nz)
    expect(count(solid)).toBe(0)
    expect(count(voxelizeMesh(new Float32Array(0), null, FINE))).toBe(0)
  })
  it('does not throw for triangles partly or fully outside the grid, and keeps the result length', () => {
    const small: VoxelGrid = { nx: 4, ny: 4, nz: 4, cell: 1, origin: [0, 0, 0] }
    const far = new Float32Array([10, 10, 10, 11, 10, 10, 10, 11, 10])
    const farSolid = voxelizeMesh(far, null, small)
    expect(farSolid.length).toBe(64)
    expect(count(farSolid)).toBe(0)
    const crossing = new Float32Array([-5, 0.5, 0.5, 9, 0.5, 0.5, 2, 9, 0.5])
    const solid = voxelizeMesh(crossing, null, small)
    expect(solid.length).toBe(64)
    expect(count(solid)).toBeGreaterThan(0)
    const huge = new Float32Array([-1e6, -1e6, 2, 1e6, -1e6, 2, 0, 1e6, 2])
    expect(() => voxelizeMesh(huge, null, small)).not.toThrow()
  })
  it('ignores degenerate (zero-area) triangles', () => {
    const line = new Float32Array([0, 0, 0, 0.1, 0.1, 0.1, 0.2, 0.2, 0.2])
    expect(count(voxelizeMesh(line, null, FINE))).toBe(0)
    const point = new Float32Array([0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1])
    expect(count(voxelizeMesh(point, null, FINE))).toBe(0)
  })
  it('ignores triangles with NaN or infinite positions without throwing', () => {
    const bad = new Float32Array([NaN, 0, 0, 0.1, 0, 0, 0, 0.1, 0, 0, 0, 0, Infinity, 0, 0, 0, 0.1, 0])
    expect(() => voxelizeMesh(bad, null, FINE)).not.toThrow()
    expect(count(voxelizeMesh(bad, null, FINE))).toBe(0)
  })
  it('does not let one bad triangle stop a good closed shell from filling', () => {
    const cube = box(0.4)
    const s = soup(cube.positions, cube.indices)
    const withBad = new Float32Array(s.length + 9)
    withBad.set(s)
    withBad.set([NaN, NaN, NaN, 0, 0, 0, 1, 1, 1], s.length)
    const solid = voxelizeMesh(withBad, null, FINE)
    expect(solid[cellAt(FINE, 0, 0, 0)]).toBe(1)
  })
  it('marks a single triangle as a thin shell, not a filled volume', () => {
    const tri = new Float32Array([-0.4, -0.4, 0.01, 0.4, -0.4, 0.01, -0.4, 0.4, 0.01])
    const n = count(voxelizeMesh(tri, null, FINE))
    expect(n).toBeGreaterThan(50)
    expect(n).toBeLessThan(FINE.nx * FINE.ny * 6)
  })
})
