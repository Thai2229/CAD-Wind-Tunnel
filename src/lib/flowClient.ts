import type { FlowRequest, FlowResult } from './flowProtocol'
import { callWorker, type WorkerLike } from './workerClient'

// A solve for a typical model takes about a second; this leaves room for a slow machine and a very heavy mesh.
export const FLOW_SOLVE_TIMEOUT_MS = 20_000

// Runs one solve in a fresh worker (terminated when it finishes, times out or the signal aborts). The request's
// arrays are handed over, so they are empty afterwards.
export function solveFlow(request: FlowRequest, signal: AbortSignal): Promise<FlowResult> {
  const worker = new Worker(new URL('../workers/flowSolve.worker.ts', import.meta.url), { type: 'module' })
  const transfer: Transferable[] = [request.positions.buffer as ArrayBuffer]
  if (request.indices) transfer.push(request.indices.buffer as ArrayBuffer)
  return callWorker<FlowRequest, FlowResult>(worker as unknown as WorkerLike, request, {
    timeoutMs: FLOW_SOLVE_TIMEOUT_MS,
    transfer,
    signal,
  })
}
