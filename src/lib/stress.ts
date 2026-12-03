// How disturbed the air is by the model, as a number in [0, 1], and the colour that shows it.

// A speed ratio this far from 1 (slower or faster than the freestream) counts as fully disturbed.
export const STRESS_FULL = 0.6

export const STRESS_LEGEND: { label: string; stress: number }[] = [
  { label: 'Calm', stress: 0 },
  { label: 'Disturbed', stress: 0.5 },
  { label: 'Strongly disturbed', stress: 1 },
]

// speedRatio is local speed over freestream. wake (0..1) is the visual wake estimate behind the body; the larger of the two wins.
export function flowStress(speedRatio: number, wake?: number): number {
  if (!Number.isFinite(speedRatio)) return 0
  let w = 0
  if (wake !== undefined && Number.isFinite(wake)) w = wake
  return Math.min(1, Math.max(0, Math.max(Math.abs(speedRatio - 1) / STRESS_FULL, w)))
}

const GREEN = [0.18, 0.8, 0.44] as const
const YELLOW = [0.98, 0.8, 0.2] as const
const RED = [0.9, 0.22, 0.2] as const

// Green to yellow to red, in sRGB.
export function stressColor(s: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  let t = 0
  if (Number.isFinite(s)) t = Math.min(1, Math.max(0, s))
  let from: readonly number[] = GREEN
  let to: readonly number[] = YELLOW
  let u = t / 0.5
  if (t > 0.5) {
    from = YELLOW
    to = RED
    u = (t - 0.5) / 0.5
  }
  out[0] = from[0]! + (to[0]! - from[0]!) * u
  out[1] = from[1]! + (to[1]! - from[1]!) * u
  out[2] = from[2]! + (to[2]! - from[2]!) * u
  return out
}

function toLinear(c: number): number {
  if (c <= 0.04045) return c / 12.92
  return ((c + 0.055) / 1.055) ** 2.4
}

// The same colour as three.js vertex colours want it: linear light.
export function stressColorLinear(s: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  stressColor(s, out)
  out[0] = toLinear(out[0])
  out[1] = toLinear(out[1])
  out[2] = toLinear(out[2])
  return out
}
