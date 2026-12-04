import { describe, expect, it } from 'vitest'
import { FLOW_DEBOUNCE_MS, flowDelay, flowReducer, flowStatusText, flowView, type FlowOutcome } from './flowState'
import type { LoadedModel } from './loadModel'
import type { SolvedFlow } from './useFlowField'

const modelA = { name: 'a' } as unknown as LoadedModel
const modelB = { name: 'b' } as unknown as LoadedModel
const solved = { velocity: new Float32Array(3), solid: new Uint8Array(1) } as unknown as SolvedFlow

const done = (model: LoadedModel, azimuth: number, elevation: number, field: SolvedFlow | null, failed = false): FlowOutcome => ({
  model,
  azimuth,
  elevation,
  field,
  failed,
})

describe('flowStatusText', () => {
  it('is empty when there is nothing to say, so the live region adds no text or gap', () => {
    expect(flowStatusText('idle')).toBe('')
    expect(flowStatusText('ready')).toBe('')
  })
  it('says what is happening', () => {
    expect(flowStatusText('computing')).toBe('Computing airflow...')
    expect(flowStatusText('failed')).toBe('Could not compute airflow around this shape.')
  })
})

describe('flowView', () => {
  it('is idle with no model, whatever was solved before', () => {
    expect(flowView(null, 0, 0, done(modelA, 0, 0, solved))).toEqual({ state: 'idle', field: null })
    expect(flowView(null, 0, 0, null)).toEqual({ state: 'idle', field: null })
  })
  it('computes with no field for a model nothing was solved for', () => {
    expect(flowView(modelA, 0, 0, null)).toEqual({ state: 'computing', field: null })
    expect(flowView(modelB, 0, 0, done(modelA, 0, 0, solved))).toEqual({ state: 'computing', field: null })
  })
  it('keeps the previous field of the same model while new angles are solved', () => {
    expect(flowView(modelA, 30, 0, done(modelA, 0, 0, solved))).toEqual({ state: 'computing', field: solved })
    expect(flowView(modelA, 0, 10, done(modelA, 0, 0, solved))).toEqual({ state: 'computing', field: solved })
  })
  it('is ready with the field once it matches the angles', () => {
    expect(flowView(modelA, 30, 5, done(modelA, 30, 5, solved))).toEqual({ state: 'ready', field: solved })
  })
  it('is failed, with no field, when the solve for these angles failed', () => {
    expect(flowView(modelA, 30, 5, done(modelA, 30, 5, null, true))).toEqual({ state: 'failed', field: null })
  })
})

describe('flowReducer', () => {
  it('stores a solved or failed outcome', () => {
    const outcome = done(modelA, 0, 0, solved)
    expect(flowReducer(null, { type: 'outcome', outcome })).toBe(outcome)
    const failed = done(modelA, 0, 0, null, true)
    expect(flowReducer(outcome, { type: 'outcome', outcome: failed })).toBe(failed)
  })
  it('clears everything, so the typed arrays and the old model can be freed', () => {
    const outcome = done(modelA, 0, 0, solved)
    expect(flowReducer(outcome, { type: 'clear' })).toBeNull()
    expect(flowReducer(null, { type: 'clear' })).toBeNull()
  })
})

describe('flowDelay', () => {
  it('waits while a slider is being dragged and not at all for a click or a preset', () => {
    expect(flowDelay(false)).toBe(FLOW_DEBOUNCE_MS)
    expect(flowDelay(true)).toBe(0)
    expect(FLOW_DEBOUNCE_MS).toBeGreaterThan(0)
  })
})
