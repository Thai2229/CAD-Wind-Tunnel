import type { BufferGeometry } from 'three'
import type { Vec3 } from './flowField'
import { mergeMeshes, transformPositions } from './modelWorld'
import { modelPlacement } from './modelPlacement'

export type MeshParts = { positions: Float32Array; indices: Uint32Array | null }[]

// Plain typed arrays out of three.js geometries, for the solver (and the worker, which has no three.js geometry).
// Positions come out as xyz floats even if the attribute is interleaved or normalised; indices as Uint32Array.
export function geometryParts(geometries: BufferGeometry[]): MeshParts {
  const parts: MeshParts = []
  for (const g of geometries) {
    const attribute = g.getAttribute('position')
    if (!attribute || attribute.count === 0) continue
    let positions: Float32Array
    if (!(attribute as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute && attribute.array instanceof Float32Array && attribute.array.length === attribute.count * 3) {
      positions = attribute.array
    } else {
      positions = new Float32Array(attribute.count * 3)
      for (let i = 0; i < attribute.count; i++) {
        positions[i * 3] = attribute.getX(i)
        positions[i * 3 + 1] = attribute.getY(i)
        positions[i * 3 + 2] = attribute.getZ(i)
      }
    }
    const index = g.getIndex()
    let indices: Uint32Array | null = null
    if (index) {
      if (index.array instanceof Uint32Array) indices = index.array
      else indices = Uint32Array.from(index.array)
    }
    parts.push({ positions, indices })
  }
  return parts
}

// The model as it stands in the tunnel: every part moved by the placement matrix the scene draws with, then merged.
// New arrays: the parts are not modified, so the result can be transferred to a worker.
export function buildFlowBody(parts: MeshParts, displaySize: Vec3, azimuthDeg: number, elevationDeg: number) {
  const { matrix } = modelPlacement(displaySize, azimuthDeg, elevationDeg)
  return mergeMeshes(parts.map((p) => ({ positions: transformPositions(p.positions, matrix), indices: p.indices })))
}
