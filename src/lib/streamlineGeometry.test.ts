import { describe, expect, it } from 'vitest'
import { buildFlowBody, type MeshParts } from './flowBody'
import { flowSamplerFor, runFlowSolve } from './flowProtocol'
import { WAKE_DEFICIT, wakeFactor, type Obstacle, type Vec3 } from './flowField'
import { FADE_CALM, FADE_DISTURBED, analyticLines, lineBrightness, numericLines } from './streamlineGeometry'
import { stressColorLinear } from './stress'
import { streamlineSeedsInSphere } from './streamlineSeeds'
import { windRotation } from './windFrame'
import { SPHERE_RADIUS } from './windOrigin'
import { MODEL_MAX_RADIUS } from './tunnel'
import type { SolvedFlow } from './useFlowField'

function boxParts(s: number): MeshParts {
  const v: number[] = []
  for (const x of [-s / 2, s / 2]) for (const y of [-s / 2, s / 2]) for (const z of [-s / 2, s / 2]) v.push(x, y, z)
  const quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]
  const idx: number[] = []
  for (const q of quads) idx.push(q[0]!, q[1]!, q[2]!, q[0]!, q[2]!, q[3]!)
  return [{ positions: new Float32Array(v), indices: new Uint32Array(idx) }]
}

const INLET_X = -3.8
const IDENTITY = windRotation(0, 0)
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
  it('draws straight green lines along the wind, inside the sphere, when there is no model', () => {
    const seeds = streamlineSeedsInSphere(SPHERE_RADIUS, null, 100, INLET_X)
    const lines = analyticLines(NO_BODY, seeds, IDENTITY)
    expect(lines.segments).toBeGreaterThan(seeds.length * 20)
    expect(lines.positions.length).toBe(lines.segments * 6)
    expect(lines.colors.length).toBe(lines.segments * 6)
    for (let s = 0; s < lines.segments; s++) {
      expect(lines.positions[s * 6 + 4]).toBeCloseTo(lines.positions[s * 6 + 1]!, 3)
      expect(lines.positions[s * 6 + 5]).toBeCloseTo(lines.positions[s * 6 + 2]!, 3)
    }
    for (let i = 0; i < lines.positions.length; i += 3) {
      expect(Math.hypot(lines.positions[i]!, lines.positions[i + 1]!, lines.positions[i + 2]!)).toBeLessThanOrEqual(SPHERE_RADIUS + 1e-4)
    }
    // stress 0 is green, drawn at the calm brightness
    for (let i = 0; i < lines.colors.length; i += 3) {
      expect(lines.colors[i]).toBeCloseTo(GREEN[0] * FADE_CALM, 5)
      expect(lines.colors[i + 1]).toBeCloseTo(GREEN[1] * FADE_CALM, 5)
      expect(lines.colors[i + 2]).toBeCloseTo(GREEN[2] * FADE_CALM, 5)
    }
  })
  it('turns the lines back to the model frame: with the wind from above they run straight down', () => {
    const rotation = windRotation(0, 90)
    const lines = analyticLines(NO_BODY, streamlineSeedsInSphere(SPHERE_RADIUS, null, 100, INLET_X), rotation)
    expect(lines.segments).toBeGreaterThan(0)
    for (let s = 0; s < lines.segments; s++) {
      expect(lines.positions[s * 6 + 3]).toBeCloseTo(lines.positions[s * 6]!, 3)
      expect(lines.positions[s * 6 + 5]).toBeCloseTo(lines.positions[s * 6 + 2]!, 3)
      expect(lines.positions[s * 6 + 4]!).toBeLessThan(lines.positions[s * 6 + 1]!)
    }
  })
  it('gives finite numbers for a flat obstacle', () => {
    const flat: Obstacle = { center: [0, 0, 0], halfExtents: [0.001, 0.9, 1.2] }
    const lines = analyticLines(flat, streamlineSeedsInSphere(SPHERE_RADIUS, flat, 100, INLET_X), IDENTITY)
    expect(lines.segments).toBeGreaterThan(0)
    for (const v of lines.positions) expect(Number.isFinite(v)).toBe(true)
    for (const v of lines.colors) expect(Number.isFinite(v)).toBe(true)
  })
})

describe('numericLines (around the real shape)', () => {
  const size = (MODEL_MAX_RADIUS / Math.sqrt(3)) * 2
  const half = size / 2
  const body = buildFlowBody(boxParts(size), 0, 0)
  const result = runFlowSolve({ positions: body.positions, indices: body.indices, maxCells: 40_000 })
  const obstacle: Obstacle = { center: [0, 0, 0], halfExtents: [half, half, half] }
  const field: SolvedFlow = { grid: result.grid, solid: result.solid, velocity: result.velocity, freestream: 1, obstacle, rotation: IDENTITY }
  const sampler = flowSamplerFor(field)
  const seeds = streamlineSeedsInSphere(SPHERE_RADIUS, obstacle, 100, INLET_X)
  const lines = numericLines(field, seeds)

  it('has matching position and colour buffers', () => {
    expect(lines.segments).toBeGreaterThan(1500)
    expect(lines.positions.length).toBe(lines.segments * 6)
    expect(lines.colors.length).toBe(lines.segments * 6)
  })
  it('keeps every end point inside the sphere', () => {
    for (let i = 0; i < lines.positions.length; i += 3) {
      expect(Math.hypot(lines.positions[i]!, lines.positions[i + 1]!, lines.positions[i + 2]!)).toBeLessThanOrEqual(SPHERE_RADIUS + 1e-4)
    }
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
  it('colours the upstream part green and some of the air near the body towards red', () => {
    // in linear light green has almost no red; yellow and red have a lot
    let upstreamRed = Infinity
    let redMax = 0
    for (let s = 0; s < lines.segments; s++) {
      const r = lines.colors[s * 6]!
      redMax = Math.max(redMax, r)
      if (lines.positions[s * 6]! < -2.9) upstreamRed = Math.min(upstreamRed, r)
    }
    expect(upstreamRed).toBeLessThan(0.2)
    expect(upstreamRed).toBeLessThan(redMax / 3)
    expect(redMax).toBeGreaterThan(GREEN[0] + 0.3)
  })
  it('colours the region behind the body as disturbed through the wake estimate', () => {
    // the sphere cuts the lines 2 units behind the body, and the lines bend around it, so only a few pass right behind it
    let behindDisturbed = 0
    for (let s = 0; s < lines.segments; s++) {
      const p: Vec3 = [lines.positions[s * 6]!, lines.positions[s * 6 + 1]!, lines.positions[s * 6 + 2]!]
      if (p[0] > half && wakeFactor(p, obstacle) * WAKE_DEFICIT > 0.15 && lines.colors[s * 6]! > GREEN[0] * FADE_CALM + 0.05) behindDisturbed++
    }
    expect(behindDisturbed).toBeGreaterThan(3)
  })
})
