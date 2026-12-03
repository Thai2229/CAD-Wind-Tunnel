import { createFlowSampler, type FlowSampler } from './flowSampler'
import { solvePotentialFlow } from './potentialSolver'
import { smoothVelocity } from './velocitySmooth'
import { chooseGridBox, SOLVER_BOX } from './sphereDomain'
import type { VoxelGrid } from './voxelGrid'
import { voxelizeMesh } from './voxelize'

// A model in the wind frame (see buildFlowBody) and how fine a grid to use.
export type FlowRequest = { positions: Float32Array; indices: Uint32Array | null; maxCells: number }

export type FlowField = {
  grid: VoxelGrid
  solid: Uint8Array
  velocity: Float32Array
  /** speeds are relative to this (the solver runs with a freestream of 1) */
  freestream: number
}

export type FlowResult = FlowField & { iterations: number; converged: boolean; residual: number; milliseconds: number }

export type FlowResponse = { ok: true; result: FlowResult } | { ok: false; error: string }

export const FLOW_MAX_CELLS = 150_000
export const FLOW_TOLERANCE = 1e-4
export const FLOW_MAX_ITERATIONS = 3000
// Jacobi passes over the solved velocity, to round the sharp turns the field makes at voxel edges
export const FLOW_SMOOTH_PASSES = 6

// Voxelizes the body and solves potential flow around it. Runs in the flow worker; also called directly by tests.
export function runFlowSolve(request: FlowRequest): FlowResult {
  const started = performance.now()
  const grid = chooseGridBox(SOLVER_BOX.min, SOLVER_BOX.max, request.maxCells)
  const solid = voxelizeMesh(request.positions, request.indices, grid)
  const solved = solvePotentialFlow(grid, solid, { freestream: 1, tolerance: FLOW_TOLERANCE, maxIterations: FLOW_MAX_ITERATIONS })
  return {
    grid,
    solid,
    velocity: smoothVelocity(grid, solid, solved.velocity, FLOW_SMOOTH_PASSES),
    freestream: 1,
    iterations: solved.iterations,
    converged: solved.converged,
    residual: solved.residual,
    milliseconds: performance.now() - started,
  }
}

export function flowSamplerFor(field: FlowField): FlowSampler {
  return createFlowSampler(field.grid, field.solid, field.velocity, field.freestream)
}

// Posts a response and hands the big arrays over instead of copying them. If that fails, posts a plain error.
export function postFlowResponse(post: (message: unknown, transfer: Transferable[]) => void, response: FlowResponse): void {
  const transfer: Transferable[] = []
  if (response.ok) transfer.push(response.result.solid.buffer as ArrayBuffer, response.result.velocity.buffer as ArrayBuffer)
  try {
    post(response, transfer)
  } catch (e) {
    console.error(e)
    try {
      post({ ok: false, error: 'Could not send the airflow back from the worker.' }, [])
    } catch (e2) {
      console.error(e2)
    }
  }
}
