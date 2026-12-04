import type { FlowRequest, FlowResult } from './flowProtocol'
import { callWorker, WorkerCallError, type WorkerLike } from './workerClient'

// A solve for a typical model takes about a second; this leaves room for a slow machine and a very heavy mesh.
export const FLOW_SOLVE_TIMEOUT_MS = 20_000
// The worker is kept between solves (starting one costs a few hundred ms) and let go after this long unused.
export const FLOW_IDLE_MS = 60_000

type Kept = { worker: Worker; ready: boolean; dead: boolean }
let kept: Kept | null = null
let idleTimer: ReturnType<typeof setTimeout> | undefined

function drop(k: Kept) {
  if (kept === k) kept = null
}

// Terminates the kept worker, if any (on unmount and after idling).
export function disposeFlowWorker(): void {
  clearTimeout(idleTimer)
  const k = kept
  kept = null
  if (k && !k.dead) k.worker.terminate()
}

// Runs one solve in the kept worker, creating it on first use. A finished solve leaves it alive. An abort, a timeout or a
// crash terminates it, and the next solve starts a fresh one. The request's arrays are handed over, so they are empty afterwards.
export function solveFlow(request: FlowRequest, signal: AbortSignal): Promise<FlowResult> {
  clearTimeout(idleTimer)
  if (!kept || kept.dead) {
    const worker = new Worker(new URL('../workers/flowSolve.worker.ts', import.meta.url), { type: 'module' })
    const k: Kept = { worker, ready: false, dead: false }
    const terminate = worker.terminate.bind(worker)
    worker.terminate = () => {
      k.dead = true
      drop(k)
      terminate()
    }
    kept = k
  }
  const k = kept
  const transfer: Transferable[] = [request.positions.buffer as ArrayBuffer]
  if (request.indices) transfer.push(request.indices.buffer as ArrayBuffer)
  const wasReady = k.ready
  const call = callWorker<FlowRequest, FlowResult>(k.worker as unknown as WorkerLike, request, {
    timeoutMs: FLOW_SOLVE_TIMEOUT_MS,
    transfer,
    signal,
    keepAlive: true,
    ready: wasReady,
  })
  const rest = () => {
    if (k.dead || kept !== k) return
    idleTimer = setTimeout(disposeFlowWorker, FLOW_IDLE_MS)
  }
  return call.then(
    (result) => {
      k.ready = true
      rest()
      return result
    },
    (e) => {
      // a reply error means the worker answered, so it is ready and still usable
      if (e instanceof WorkerCallError && e.kind === 'reply') k.ready = true
      rest()
      throw e
    },
  )
}
