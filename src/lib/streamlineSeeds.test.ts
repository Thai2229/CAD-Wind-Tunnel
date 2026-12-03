import { describe, expect, it } from 'vitest'
import { streamlineSeedsInSphere } from './streamlineSeeds'

describe('streamlineSeedsInSphere', () => {
  const R = 3
  const INLET = -3.8
  const LIMIT = 0.92 * R
  const body = { center: [0, 0.3, -0.4] as [number, number, number], halfExtents: [1, 0.8, 0.9] as [number, number, number] }
  const k = (s: number[]) => s.map((v) => v.toFixed(9)).join(',')

  function expectOnInlet(seeds: number[][], inletX = INLET, radius = R) {
    for (const s of seeds) {
      expect(s[0]).toBeCloseTo(inletX, 9)
      expect(Math.hypot(s[1]!, s[2]!)).toBeLessThanOrEqual(0.92 * radius + 1e-9)
      expect(s.every(Number.isFinite)).toBe(true)
    }
  }

  it('puts every seed on the inlet plane inside the disc limit, without duplicates, within the budget', () => {
    const seeds = streamlineSeedsInSphere(R, body, 160, INLET)
    expect(seeds.length).toBeGreaterThan(0)
    expect(seeds.length).toBeLessThanOrEqual(160)
    expectOnInlet(seeds)
    expect(new Set(seeds.map(k)).size).toBe(seeds.length)
  })
  it('is deterministic', () => {
    expect(streamlineSeedsInSphere(R, body, 160, INLET)).toEqual(streamlineSeedsInSphere(R, body, 160, INLET))
  })
  it('covers the sphere silhouette with a coarse disc grid when there is no body', () => {
    const seeds = streamlineSeedsInSphere(R, null, 160, INLET)
    expect(seeds.length).toBeGreaterThan(20)
    expect(seeds.length).toBeLessThanOrEqual(160)
    expectOnInlet(seeds)
    expect(new Set(seeds.map(k)).size).toBe(seeds.length)
    const reach = Math.max(...seeds.map((s) => Math.hypot(s[1]!, s[2]!)))
    expect(reach).toBeGreaterThan(0.75 * LIMIT)
    expect(Math.max(...seeds.map((s) => s[1]!))).toBeGreaterThan(0.6 * LIMIT)
    expect(Math.min(...seeds.map((s) => s[1]!))).toBeLessThan(-0.6 * LIMIT)
    expect(Math.max(...seeds.map((s) => s[2]!))).toBeGreaterThan(0.6 * LIMIT)
    expect(Math.min(...seeds.map((s) => s[2]!))).toBeLessThan(-0.6 * LIMIT)
  })
  it('adds a denser grid over the body shadow', () => {
    const withBody = streamlineSeedsInSphere(R, body, 160, INLET)
    const without = streamlineSeedsInSphere(R, null, 160, INLET)
    const [, cy, cz] = body.center
    const inShadow = (s: number[]) =>
      Math.abs(s[1]! - cy) <= body.halfExtents[1] * 1.4 + 1e-9 && Math.abs(s[2]! - cz) <= body.halfExtents[2] * 1.4 + 1e-9
    expect(withBody.length).toBeGreaterThan(without.length)
    expect(withBody.filter(inShadow).length).toBeGreaterThan(without.filter(inShadow).length + 8)
  })
  it('includes seeds on the horizontal and vertical centre lines of the shadow', () => {
    const seeds = streamlineSeedsInSphere(R, body, 160, INLET)
    const [, cy, cz] = body.center
    const horizontal = seeds.filter((s) => Math.abs(s[1]! - cy) < 1e-6 && Math.abs(s[2]! - cz) <= body.halfExtents[2] * 1.4)
    const vertical = seeds.filter((s) => Math.abs(s[2]! - cz) < 1e-6 && Math.abs(s[1]! - cy) <= body.halfExtents[1] * 1.4)
    expect(horizontal.length).toBeGreaterThanOrEqual(3)
    expect(vertical.length).toBeGreaterThanOrEqual(3)
  })
  it('clips the shadow grid to the disc for a body larger than the sphere', () => {
    const seeds = streamlineSeedsInSphere(R, { center: [0, 0, 0], halfExtents: [5, 5, 5] }, 160, INLET)
    expect(seeds.length).toBeGreaterThan(0)
    expect(seeds.length).toBeLessThanOrEqual(160)
    expectOnInlet(seeds)
    expect(new Set(seeds.map(k)).size).toBe(seeds.length)
  })
  it('clips a shadow that sticks out of the disc', () => {
    expectOnInlet(streamlineSeedsInSphere(R, { center: [0, 2, 1.5], halfExtents: [1, 1, 1] }, 160, INLET))
  })
  it('handles a zero-size body', () => {
    const seeds = streamlineSeedsInSphere(R, { center: [0, 0.2, 0.1], halfExtents: [0, 0, 0] }, 160, INLET)
    expect(seeds.length).toBeGreaterThan(0)
    expectOnInlet(seeds)
    expect(new Set(seeds.map(k)).size).toBe(seeds.length)
  })
  it('never exceeds a small budget, and gives nothing for 0', () => {
    expect(streamlineSeedsInSphere(R, body, 12, INLET).length).toBeLessThanOrEqual(12)
    expect(streamlineSeedsInSphere(R, null, 5, INLET).length).toBeLessThanOrEqual(5)
    expect(streamlineSeedsInSphere(R, body, 0, INLET)).toEqual([])
  })
  it('follows the inlet plane position and the radius', () => {
    expectOnInlet(streamlineSeedsInSphere(1.5, null, 100, -2.4), -2.4, 1.5)
    expectOnInlet(streamlineSeedsInSphere(1.5, { center: [0, 0, 0], halfExtents: [0.5, 0.5, 0.5] }, 100, -2.4), -2.4, 1.5)
  })
})
