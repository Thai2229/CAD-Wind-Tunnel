import { useEffect, useReducer } from 'react'
import type { Obstacle } from './flowField'
import { disposeFlowWorker, solveFlow } from './flowClient'
import { buildFlowBody, geometryParts, windFrameObstacle } from './flowBody'
import { FLOW_MAX_CELLS, type FlowField } from './flowProtocol'
import type { LoadedModel } from './loadModel'
import { FLOW_DEBOUNCE_MS, flowDelay, flowReducer, flowView } from './flowState'
import { windRotation } from './windFrame'
import { WorkerCallError } from './workerClient'

export { FLOW_DEBOUNCE_MS }

export type FlowState = 'idle' | 'computing' | 'ready' | 'failed'

// A solved field (in the wind frame) plus the box the model fills in it (used to colour the wake behind the body) and
// the rotation that took the model into the wind frame (so the lines can be turned back).
export type SolvedFlow = FlowField & { obstacle: Obstacle; rotation: number[] }

// Solves the airflow around the model in a background worker whenever the model or the wind angles change (after a
// short pause for a slider drag (so it makes one solve) and at once for a click or preset (discrete), and a stale solve is terminated). While a new solve runs the previous
// field for the same model stays, so the lines do not vanish. No model: nothing to solve.
export function useFlowField(model: LoadedModel | null, azimuth: number, elevation: number, discrete: boolean): { state: FlowState; field: SolvedFlow | null } {
  const [outcome, dispatch] = useReducer(flowReducer, null)

  useEffect(() => {
    if (!model) {
      // let go of the old field and model (about 150k cells of velocity) as soon as the model is removed
      dispatch({ type: 'clear' })
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const body = buildFlowBody(geometryParts(model.geometries), azimuth, elevation)
          const result = await solveFlow({ positions: body.positions, indices: body.indices, maxCells: FLOW_MAX_CELLS }, controller.signal)
          if (controller.signal.aborted) return
          const obstacle = windFrameObstacle(model.displaySize, azimuth, elevation)
          const rotation = windRotation(azimuth, elevation)
          const { grid, solid, velocity, freestream } = result
          dispatch({ type: 'outcome', outcome: { model, azimuth, elevation, field: { grid, solid, velocity, freestream, obstacle, rotation }, failed: false } })
        } catch (e) {
          if (controller.signal.aborted || (e instanceof WorkerCallError && e.kind === 'aborted')) return
          console.error(e)
          dispatch({ type: 'outcome', outcome: { model, azimuth, elevation, field: null, failed: true } })
        }
      })()
    }, flowDelay(discrete))
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [model, azimuth, elevation, discrete])

  // let the worker go when the page unmounts
  useEffect(() => disposeFlowWorker, [])

  return flowView(model, azimuth, elevation, outcome)
}
