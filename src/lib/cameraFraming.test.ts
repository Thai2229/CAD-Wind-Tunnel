import { describe, expect, it } from 'vitest'
import { framingFor } from './cameraFraming'

describe('framingFor', () => {
  it('calls a window narrow only when it is taller than wide', () => {
    expect(framingFor(0.56).narrow).toBe(true)
    expect(framingFor(0.999).narrow).toBe(true)
    expect(framingFor(1).narrow).toBe(false)
    expect(framingFor(1.78).narrow).toBe(false)
  })
  it('stands further back for a narrow window than for a wide one', () => {
    expect(framingFor(0.56).distance).toBeGreaterThan(framingFor(1.78).distance)
  })
  it('never gets closer as the window gets narrower', () => {
    let last = 0
    for (let a = 4; a >= 0.1; a -= 0.05) {
      const d = framingFor(a).distance
      expect(d).toBeGreaterThanOrEqual(last - 1e-12)
      last = d
    }
  })
  it('is continuous at aspect 1', () => {
    expect(Math.abs(framingFor(0.9999).distance - framingFor(1).distance)).toBeLessThan(0.01)
  })
  it('stays finite and inside the orbit limits for 0, negative, NaN, infinite and huge aspects', () => {
    for (const a of [0, -1, NaN, Infinity, -Infinity, 1e-12, 1e12]) {
      const f = framingFor(a)
      expect(Number.isFinite(f.distance)).toBe(true)
      expect(f.distance).toBeGreaterThanOrEqual(4.5)
      expect(f.distance).toBeLessThanOrEqual(20)
    }
  })
  it('treats NaN as a wide window', () => {
    expect(framingFor(NaN).narrow).toBe(false)
  })
})
