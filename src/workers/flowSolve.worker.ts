// Voxelizes the model and solves the airflow off the main thread, so dragging a slider never freezes the page.
// It needs no eval and no network: plain typed-array maths.
import { postFlowResponse, runFlowSolve, type FlowRequest, type FlowResponse } from '../lib/flowProtocol'

const ctx = self as unknown as {
  onmessage: ((e: { data: FlowRequest }) => void) | null
  postMessage(message: unknown, transfer: Transferable[]): void
}

// nothing to load, so it is ready at once (callWorker waits for this before starting its solve timer)
ctx.postMessage({ ready: true }, [])

ctx.onmessage = (e) => {
  let response: FlowResponse
  try {
    response = { ok: true, result: runFlowSolve(e.data) }
  } catch (err) {
    console.error(err)
    response = { ok: false, error: 'Could not compute airflow around this shape.' }
  }
  postFlowResponse((message, transfer) => ctx.postMessage(message, transfer), response)
}
