import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FLOW_IDLE_MS, disposeFlowWorker, solveFlow } from './flowClient'

type Fake = {
  postMessage: ReturnType<typeof vi.fn>
  terminateSpy: ReturnType<typeof vi.fn>
  terminate: () => void
  onmessage: ((e: { data: unknown }) => void) | null
  onerror: ((e: { message?: string }) => void) | null
  onmessageerror: null
}
const made: Fake[] = []

class FakeWorker implements Fake {
  postMessage = vi.fn()
  // flowClient wraps terminate, so the spy is kept apart
  terminateSpy = vi.fn()
  terminate = () => this.terminateSpy()
  onmessage: Fake['onmessage'] = null
  onerror: Fake['onerror'] = null
  onmessageerror = null
  constructor() {
    made.push(this)
    // like the real worker: says it is ready as soon as it starts
    queueMicrotask(() => this.onmessage?.({ data: { ready: true } }))
  }
}

const request = () => ({ positions: new Float32Array(3), indices: null, maxCells: 100 })
const reply = (w: Fake) => w.onmessage!({ data: { ok: true, result: { done: true } } })

describe('solveFlow', () => {
  beforeEach(() => {
    made.length = 0
    vi.useFakeTimers()
    vi.stubGlobal('Worker', FakeWorker)
  })
  afterEach(() => {
    disposeFlowWorker()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('reuses one worker for consecutive solves', async () => {
    const a = solveFlow(request(), new AbortController().signal)
    await vi.advanceTimersByTimeAsync(0)
    reply(made[0]!)
    await a
    const b = solveFlow(request(), new AbortController().signal)
    reply(made[0]!)
    await b
    expect(made).toHaveLength(1)
    expect(made[0]!.terminateSpy).not.toHaveBeenCalled()
    expect(made[0]!.postMessage).toHaveBeenCalledTimes(2)
  })

  it('terminates a running solve on abort and makes a new worker for the next one', async () => {
    const controller = new AbortController()
    const a = solveFlow(request(), controller.signal)
    a.catch(() => {})
    await vi.advanceTimersByTimeAsync(0)
    controller.abort()
    await expect(a).rejects.toMatchObject({ kind: 'aborted' })
    expect(made[0]!.terminateSpy).toHaveBeenCalledTimes(1)
    const b = solveFlow(request(), new AbortController().signal)
    await vi.advanceTimersByTimeAsync(0)
    expect(made).toHaveLength(2)
    reply(made[1]!)
    await b
  })

  it('lets the worker go after it has been idle, and makes a new one after that', async () => {
    const a = solveFlow(request(), new AbortController().signal)
    await vi.advanceTimersByTimeAsync(0)
    reply(made[0]!)
    await a
    await vi.advanceTimersByTimeAsync(FLOW_IDLE_MS + 1)
    expect(made[0]!.terminateSpy).toHaveBeenCalledTimes(1)
    const b = solveFlow(request(), new AbortController().signal)
    await vi.advanceTimersByTimeAsync(0)
    expect(made).toHaveLength(2)
    reply(made[1]!)
    await b
  })

  it('does not let the idle timer kill a worker that is busy', async () => {
    const a = solveFlow(request(), new AbortController().signal)
    await vi.advanceTimersByTimeAsync(0)
    reply(made[0]!)
    await a
    await vi.advanceTimersByTimeAsync(FLOW_IDLE_MS - 1000)
    const b = solveFlow(request(), new AbortController().signal)
    await vi.advanceTimersByTimeAsync(2000)
    expect(made[0]!.terminateSpy).not.toHaveBeenCalled()
    reply(made[0]!)
    await b
  })

  it('disposeFlowWorker terminates the worker, and is safe with none', async () => {
    disposeFlowWorker()
    const a = solveFlow(request(), new AbortController().signal)
    await vi.advanceTimersByTimeAsync(0)
    reply(made[0]!)
    await a
    disposeFlowWorker()
    expect(made[0]!.terminateSpy).toHaveBeenCalledTimes(1)
  })
})
