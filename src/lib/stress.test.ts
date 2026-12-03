import { describe, expect, it } from 'vitest'
import { STRESS_FULL, STRESS_LEGEND, flowStress, stressColor } from './stress'

const GREEN = [0.18, 0.8, 0.44]
const YELLOW = [0.98, 0.8, 0.2]
const RED = [0.9, 0.22, 0.2]

function expectRgb(c: number[], expected: number[]) {
  for (let i = 0; i < 3; i++) expect(c[i]).toBeCloseTo(expected[i]!, 9)
}

function hue([r, g, b]: number[]): number {
  const max = Math.max(r!, g!, b!)
  const min = Math.min(r!, g!, b!)
  const d = max - min
  if (d === 0) return 0
  let h = 0
  if (max === r) h = ((g! - b!) / d) % 6
  if (max === g) h = (b! - r!) / d + 2
  if (max === b) h = (r! - g!) / d + 4
  return h * 60
}

describe('flowStress', () => {
  it('exports STRESS_FULL = 0.6', () => {
    expect(STRESS_FULL).toBe(0.6)
  })
  it('is 0 for undisturbed flow and 1 at a deviation of STRESS_FULL', () => {
    expect(flowStress(1)).toBe(0)
    expect(flowStress(1 + STRESS_FULL)).toBeCloseTo(1, 12)
    expect(flowStress(1 - STRESS_FULL)).toBeCloseTo(1, 12)
  })
  it('is linear in between', () => {
    expect(flowStress(1.3)).toBeCloseTo(0.5, 12)
    expect(flowStress(0.7)).toBeCloseTo(0.5, 12)
  })
  it('clamps to 1 and does not go below 0', () => {
    expect(flowStress(5)).toBe(1)
    expect(flowStress(0)).toBeCloseTo(1, 12)
    expect(flowStress(-3)).toBe(1)
    expect(flowStress(1, -2)).toBe(0)
  })
  it('treats slowdown and speed-up the same', () => {
    expect(flowStress(0.5)).toBeCloseTo(flowStress(1.5), 12)
    expect(flowStress(0.8)).toBeCloseTo(flowStress(1.2), 12)
  })
  it('lets a larger wake value dominate and a smaller one be ignored', () => {
    expect(flowStress(1, 0.8)).toBeCloseTo(0.8, 12)
    expect(flowStress(1.3, 0.2)).toBeCloseTo(0.5, 12)
    expect(flowStress(1.3, 0.9)).toBeCloseTo(0.9, 12)
    expect(flowStress(1.6, 0.3)).toBe(1)
  })
  it('clamps the wake value to [0, 1]', () => {
    expect(flowStress(1, 7)).toBe(1)
    expect(flowStress(1, -7)).toBe(0)
  })
  it('gives 0 for a non-finite speed ratio and stays finite and in range for any input', () => {
    for (const v of [NaN, Infinity, -Infinity]) {
      expect(flowStress(v)).toBe(0)
      expect(flowStress(v, 0)).toBe(0)
    }
    for (const w of [NaN, Infinity, -Infinity]) {
      const s = flowStress(1.3, w)
      expect(Number.isFinite(s)).toBe(true)
      expect(s).toBeGreaterThanOrEqual(0)
      expect(s).toBeLessThanOrEqual(1)
    }
  })
})

describe('stressColor', () => {
  it('hits the anchors exactly', () => {
    expectRgb(stressColor(0), GREEN)
    expectRgb(stressColor(0.5), YELLOW)
    expectRgb(stressColor(1), RED)
  })
  it('interpolates linearly between anchors', () => {
    expectRgb(stressColor(0.25), GREEN.map((v, i) => (v + YELLOW[i]!) / 2))
    expectRgb(stressColor(0.75), YELLOW.map((v, i) => (v + RED[i]!) / 2))
  })
  it('moves from green through yellow to red (hue decreases along s)', () => {
    let prev = Infinity
    for (let i = 0; i <= 20; i++) {
      const h = hue(stressColor(i / 20))
      expect(h).toBeLessThanOrEqual(prev + 1e-9)
      prev = h
    }
    expect(hue(stressColor(0))).toBeGreaterThan(hue(stressColor(0.5)))
    expect(hue(stressColor(0.5))).toBeGreaterThan(hue(stressColor(1)))
  })
  it('has a red channel that grows and a green channel that falls where expected', () => {
    expect(stressColor(0.5)[0]).toBeGreaterThan(stressColor(0)[0])
    expect(stressColor(0.25)[0]).toBeGreaterThan(stressColor(0)[0])
    expect(stressColor(1)[1]).toBeLessThan(stressColor(0.5)[1])
    expect(stressColor(1)[1]).toBeLessThan(stressColor(0.75)[1])
  })
  it('clamps outside [0, 1]', () => {
    expectRgb(stressColor(-5), GREEN)
    expectRgb(stressColor(7), RED)
  })
  it('gives green for non-finite input', () => {
    for (const v of [NaN, Infinity, -Infinity]) expectRgb(stressColor(v), GREEN)
  })
  it('writes into out and returns the same array', () => {
    const out: [number, number, number] = [9, 9, 9]
    const r = stressColor(0.5, out)
    expect(r).toBe(out)
    expectRgb(out, YELLOW)
  })
  it('returns a fresh array when no out is given', () => {
    expect(stressColor(0.3)).not.toBe(stressColor(0.3))
  })
})

describe('STRESS_LEGEND', () => {
  it('has the three labelled steps', () => {
    expect(STRESS_LEGEND).toEqual([
      { label: 'Calm', stress: 0 },
      { label: 'Disturbed', stress: 0.5 },
      { label: 'Strongly disturbed', stress: 1 },
    ])
  })
})
