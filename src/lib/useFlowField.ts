import { useEffect, useState } from 'react'
import type { Obstacle } from './flowField'
import { solveFlow } from './flowClient'
import { buildFlowBody, geometryParts } from './flowBody'
import { FLOW_MAX_CELLS, type FlowField } from './flowProtocol'
import type { LoadedModel } from './loadModel'
import { modelPlacement } from './modelPlacement'
import { WorkerCallError } from './workerClient'

export const FLOW_DEBOUNCE_MS = 250

export type FlowState = 'idle' | 'computing' | 'ready' | 'failed'

// A solved field plus the box the model fills in it (used to colour the wake behind the body).
export type SolvedFlow = FlowField & { obstacle: Obstacle }

type Outcome = { model: LoadedModel; azimuth: number; elevation: number; field: SolvedFlow | null; failed: boolean }

// Solves the airflow around the model in a background worker whenever the model or the wind angles change (after a
// short pause, so a slider drag makes one solve, and a stale solve is terminated). While a new solve runs the previous
// field for the same model stays, so the lines do not vanish. No model: nothing to solve.
export function useFlowField(model: LoadedModel | null, azimuth: number, elevation: number): { state: FlowState; field: SolvedFlow | null } {
  const [outcome, setOutcome] = useState<Outcome | null>(null)

  useEffect(() => {
    if (!model) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const body = buildFlowBody(geometryParts(model.geometries), model.displaySize, azimuth, elevation)
          const result = await solveFlow({ positions: body.positions, indices: body.indices, maxCells: FLOW_MAX_CELLS }, controller.signal)
          if (controller.signal.aborted) return
          const placement = modelPlacement(model.displaySize, azimuth, elevation)
          const half = placement.halfExtents
          const small = Math.max(1e-3 * Math.max(half[0], half[1], half[2]), 1e-6)
          const obstacle: Obstacle = {
            center: [0, placement.position[1], 0],
            halfExtents: [Math.max(half[0], small), Math.max(half[1], small), Math.max(half[2], small)],
          }
          const { grid, solid, velocity, freestream } = result
          setOutcome({ model, azimuth, elevation, field: { grid, solid, velocity, freestream, obstacle }, failed: false })
        } catch (e) {
          if (controller.signal.aborted || (e instanceof WorkerCallError && e.kind === 'aborted')) return
          console.error(e)
          setOutcome({ model, azimuth, elevation, field: null, failed: true })
        }
      })()
    }, FLOW_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [model, azimuth, elevation])

  if (!model) return { state: 'idle', field: null }
  if (!outcome || outcome.model !== model) return { state: 'computing', field: null }
  if (outcome.azimuth !== azimuth || outcome.elevation !== elevation) return { state: 'computing', field: outcome.field }
  if (outcome.failed) return { state: 'failed', field: null }
  return { state: 'ready', field: outcome.field }
}
