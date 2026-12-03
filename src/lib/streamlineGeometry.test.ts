import { describe, expect, it } from 'vitest'
import { buildFlowBody, type MeshParts } from './flowBody'
import { flowSamplerFor, runFlowSolve } from './flowProtocol'
import { WAKE_DEFICIT, wakeFactor, type Obstacle, type Vec3 } from './flowField'
import { FADE_CALM, FADE_DISTURBED, analyticLines, lineBrightness, numericLines } from './streamlineGeometry'
import { stressColorLinear } from './stress'
import { streamlineSeeds } from './streamlineSeeds'
import { modelPlacement } from './modelPlacement'
import { SECTION } from './tunnel'
import type { SolvedFlow } from './useFlowField'

function boxParts(s: number): MeshParts {
  const v: number[] = []
  for (const x of [-s / 2, s / 2]) for (const y of [0, s]) for (const z of [-s / 2, s / 2]) v.push(x, y, z)
  const quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]
  const idx: number[] = []
  for (const q of quads) idx.push(q[0]!, q[1]!, q[2]!, q[0]!, q[2]!, q[3]!)
  return [{ positions: new Float32Array(v), indices: new Uint32Array(idx) }]
}

const NO_BODY: Obstacle = { center: [0, -100, 0], halfExtents: [0.01, 0.01, 0.01] }
const GREEN = stressColorLinear(0)

describe('lineBrightness', () => {
  it('runs from the calm to the disturbed brightness and clamps', () => {
    expect(lineBrightness(0)).toBeCloseTo(0.45, 12)
    expect(lineBrightness(1)).toBeCloseTo(0.9, 12)
    expect(lineBrightness(0.5)).toBeCloseTo(0.675, 12)
    expect(lineBrightness(-3)).toBeCloseTo(0.45, 12)
    expect(lineBrightness(7)).toBeCloseTo(0.9, 12)
    expect(FADE_DISTURBED).toBeGreaterThan(FADE_CALM)
  })
})

describe('analyticLines (the fallback)', () => {
  it('draws straight green lines along the tunnel when there is no model', () => {
    const seeds = streamlineSeeds(SECTION, null, 160)
    const lines = analyticLines(NO_BODY, seeds)
    expect(lines.segments).toBeGreaterThan(seeds.length * 100)
    expect(lines.positions.length).toBe(lines.segments * 6)
    expect(lines.colors.length).toBe(lines.segments * 6)
    for (let s = 0; s < lines.segments; s++) {
      expect(lines.positions[s * 6 + 4]).toBeCloseTo(lines.positions[s * 6 + 1]!, 3)
      expect(lines.positions[s * 6 + 5]).toBeCloseTo(lines.positions[s * 6 + 2]!, 3)
    }
    // stress 0 is green, drawn at the calm brightness
    for (let i = 0; i < lines.colors.length; i += 3) {
      expect(lines.colors[i]).toBeCloseTo(GREEN[0] * FADE_CALM, 5)
      expect(lines.colors[i + 1]).toBeCloseTo(GREEN[1] * FADE_CALM, 5)
      expect(lines.colors[i + 2]).toBeCloseTo(GREEN[2] * FADE_CALM, 5)
    }
  })
  it('gives finite numbers for a flat obstacle', () => {
    const flat: Obstacle = { center: [0, 1, 0], halfExtents: [0.001, 0.9, 1.2] }
    const lines = analyticLines(flat, streamlineSeeds(SECTION, flat, 160))
    expect(lines.segments).toBeGreaterThan(0)
    for (const v of lines.positions) expect(Number.isFinite(v)).toBe(true)
    for (const v of lines.colors) expect(Number.isFinite(v)).toBe(true)
  })
})

describe('numericLines (around the real shape)', () => {
  const size = 2.1
  const sizeVec: Vec3 = [size, size, size]
  const body = buildFlowBody(boxParts(size), sizeVec, 0, 0)
  const result = runFlowSolve({ positions: body.positions, indices: body.indices, maxCells: 40_000 })
  const placement = modelPlacement(sizeVec, 0, 0)
  const obstacle: Obstacle = { center: [0, placement.position[1], 0], halfExtents: placement.halfExtents }
  const field: SolvedFlow = { grid: result.grid, solid: result.solid, velocity: result.velocity, freestream: 1, obstacle }
  const sampler = flowSamplerFor(field)
  const seeds = streamlineSeeds(SECTION, obstacle, 160)
  const lines = numericLines(field, seeds)

  it('has matching position and colour buffers', () => {
    expect(lines.segments).toBeGreaterThan(5000)
    expect(lines.positions.length).toBe(lines.segments * 6)
    expect(lines.colors.length).toBe(lines.segments * 6)
  })
  it('never draws an end point inside the solid', () => {
    const p: Vec3 = [0, 0, 0]
    for (let i = 0; i < lines.positions.length; i += 3) {
      p[0] = lines.positions[i]!
      p[1] = lines.positions[i + 1]!
      p[2] = lines.positions[i + 2]!
      expect(sampler.isSolid(p)).toBe(false)
    }
  })
  it('colours far upstream segments green and some near the body towards red', () => {
    // in linear light green has almost no red; yellow and red have a lot
    let upstreamRed = Infinity
    let redMax = 0
    for (let s = 0; s < lines.segments; s++) {
      const r = lines.colors[s * 6]!
      redMax = Math.max(redMax, r)
      if (lines.positions[s * 6]! < -7.5) upstreamRed = Math.min(upstreamRed, r)
    }
    expect(upstreamRed).toBeLessThan(0.2)
    expect(upstreamRed).toBeLessThan(redMax / 3)
    expect(redMax).toBeGreaterThan(GREEN[0] + 0.3)
  })
  it('colours the region behind the body as disturbed through the wake estimate', () => {
    // somewhere behind the body the wake value alone is at least 0.3 of the deficit, so those segments are not pure green
    let behindDisturbed = 0
    for (let s = 0; s < lines.segments; s++) {
      const p: Vec3 = [lines.positions[s * 6]!, lines.positions[s * 6 + 1]!, lines.positions[s * 6 + 2]!]
      if (p[0] > placement.halfExtents[0] && wakeFactor(p, obstacle) * WAKE_DEFICIT > 0.3 && lines.colors[s * 6]! > GREEN[0] * FADE_CALM + 0.05) behindDisturbed++
    }
    // the lines bend around the body, so only a few pass through the narrow wake region right behind it
    expect(behindDisturbed).toBeGreaterThan(3)
  })
})
