import type { LoadedModel } from './loadModel'
import type { FlowState, SolvedFlow } from './useFlowField'

export type FlowOutcome = { model: LoadedModel; azimuth: number; elevation: number; field: SolvedFlow | null; failed: boolean }

export type FlowAction = { type: 'outcome'; outcome: FlowOutcome } | { type: 'clear' }

// What the hook remembers: the last finished solve. Clearing drops the references to the field arrays and the model.
export function flowReducer(_previous: FlowOutcome | null, action: FlowAction): FlowOutcome | null {
  if (action.type === 'clear') return null
  return action.outcome
}

// What the screen should show for the current model and angles, given the last finished solve.
export function flowView(
  model: LoadedModel | null,
  azimuth: number,
  elevation: number,
  outcome: FlowOutcome | null,
): { state: FlowState; field: SolvedFlow | null } {
  if (!model) return { state: 'idle', field: null }
  if (!outcome || outcome.model !== model) return { state: 'computing', field: null }
  if (outcome.azimuth !== azimuth || outcome.elevation !== elevation) return { state: 'computing', field: outcome.field }
  if (outcome.failed) return { state: 'failed', field: null }
  return { state: 'ready', field: outcome.field }
}

// Text for the polite live region in the control panel; empty when there is nothing to say.
export function flowStatusText(state: FlowState): string {
  if (state === 'computing') return 'Computing airflow...'
  if (state === 'failed') return 'Could not compute airflow around this shape.'
  return ''
}

// How long to wait before solving after the wind changed: a slider drag fires many changes, so wait for it to settle;
// a click or a preset is one change, so solve at once.
export const FLOW_DEBOUNCE_MS = 250
export function flowDelay(discrete: boolean): number {
  if (discrete) return 0
  return FLOW_DEBOUNCE_MS
}
