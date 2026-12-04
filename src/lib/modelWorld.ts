// Moves model geometry between frames (here: into the wind frame) so the flow solver sees exactly what is drawn.

// Applies a column-major 4x4 matrix (three.js layout) to xyz triples. Returns a new array.
export function transformPositions(positions: Float32Array, matrix: ArrayLike<number>): Float32Array {
  const out = new Float32Array(positions.length)
  const m0 = matrix[0]!, m1 = matrix[1]!, m2 = matrix[2]!
  const m4 = matrix[4]!, m5 = matrix[5]!, m6 = matrix[6]!
  const m8 = matrix[8]!, m9 = matrix[9]!, m10 = matrix[10]!
  const m12 = matrix[12]!, m13 = matrix[13]!, m14 = matrix[14]!
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = positions[i]!
    const y = positions[i + 1]!
    const z = positions[i + 2]!
    out[i] = m0 * x + m4 * y + m8 * z + m12
    out[i + 1] = m1 * x + m5 * y + m9 * z + m13
    out[i + 2] = m2 * x + m6 * y + m10 * z + m14
  }
  return out
}

type Mesh = { positions: Float32Array; indices: Uint32Array | null }

// Joins meshes into one. If any part is indexed the result is indexed (plain parts get 0..n-1 indices);
// if none is, the result stays a plain triangle soup (indices null).
export function mergeMeshes(parts: Mesh[]): Mesh {
  let floats = 0
  let indexCount = 0
  let anyIndexed = false
  for (const part of parts) {
    floats += part.positions.length
    if (part.indices) {
      anyIndexed = true
      indexCount += part.indices.length
    } else {
      indexCount += part.positions.length / 3
    }
  }
  const positions = new Float32Array(floats)
  let at = 0
  let vertexBase = 0
  let indices = new Uint32Array(0)
  if (anyIndexed) indices = new Uint32Array(indexCount)
  let ii = 0
  for (const part of parts) {
    positions.set(part.positions, at)
    at += part.positions.length
    if (anyIndexed) {
      if (part.indices) {
        for (let i = 0; i < part.indices.length; i++) indices[ii++] = part.indices[i]! + vertexBase
      } else {
        for (let i = 0; i < part.positions.length / 3; i++) indices[ii++] = vertexBase + i
      }
    }
    vertexBase += part.positions.length / 3
  }
  if (!anyIndexed) return { positions, indices: null }
  return { positions, indices }
}
