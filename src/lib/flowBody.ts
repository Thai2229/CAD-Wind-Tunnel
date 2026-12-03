import type { BufferGeometry } from 'three'
import type { Obstacle, Vec3 } from './flowField'
import { mergeMeshes, transformPositions } from './modelWorld'
import { rotatedHalfExtents } from './windDirection'
import { windRotation } from './windFrame'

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

// The model as the solver sees it: the model frame (fixed, centred on the origin) turned into the wind frame, where the
// wind blows along +x. New arrays: the parts are not modified, so the result can be transferred to a worker.
export function buildFlowBody(parts: MeshParts, azimuthDeg: number, elevationDeg: number) {
  const r = windRotation(azimuthDeg, elevationDeg)
  // windRotation is row-major; transformPositions takes a column-major 4x4
  const matrix = [r[0]!, r[3]!, r[6]!, 0, r[1]!, r[4]!, r[7]!, 0, r[2]!, r[5]!, r[8]!, 0, 0, 0, 0, 1]
  return mergeMeshes(parts.map((p) => ({ positions: transformPositions(p.positions, matrix), indices: p.indices })))
}

// The box the turned model fills in the wind frame (centred on the origin), used to place seeds and to colour the wake.
// Flat models keep a tiny thickness so the flow field stays finite.
export function windFrameObstacle(displaySize: Vec3, azimuthDeg: number, elevationDeg: number): Obstacle {
  const half = rotatedHalfExtents([displaySize[0] / 2, displaySize[1] / 2, displaySize[2] / 2], azimuthDeg, elevationDeg)
  const small = Math.max(1e-3 * Math.max(half[0], half[1], half[2]), 1e-6)
  return { center: [0, 0, 0], halfExtents: [Math.max(half[0], small), Math.max(half[1], small), Math.max(half[2], small)] }
}
