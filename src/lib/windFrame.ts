// The solver works in the wind frame, where the wind blows along +x. The model stays fixed in the model frame.
// windRotation(azimuth, elevation) is the 3x3 row-major rotation R = Rz(elevation) * Ry(azimuth) (three.js conventions)
// that takes a model-frame vector into the wind frame; it sends the model-frame wind direction to exactly +x.

const DEG = Math.PI / 180

export function windRotation(azimuthDeg: number, elevationDeg: number): number[] {
  const a = azimuthDeg * DEG
  const b = elevationDeg * DEG
  const ca = Math.cos(a)
  const sa = Math.sin(a)
  const cb = Math.cos(b)
  const sb = Math.sin(b)
  return [cb * ca, -sb, cb * sa, sb * ca, cb, sb * sa, -sa, 0, ca]
}

function apply(points: Float32Array, r: number[], out: Float32Array | undefined, transpose: boolean): Float32Array {
  const result = out ?? new Float32Array(points.length)
  for (let i = 0; i + 2 < points.length; i += 3) {
    const x = points[i]!
    const y = points[i + 1]!
    const z = points[i + 2]!
    if (transpose) {
      result[i] = r[0]! * x + r[3]! * y + r[6]! * z
      result[i + 1] = r[1]! * x + r[4]! * y + r[7]! * z
      result[i + 2] = r[2]! * x + r[5]! * y + r[8]! * z
    } else {
      result[i] = r[0]! * x + r[1]! * y + r[2]! * z
      result[i + 1] = r[3]! * x + r[4]! * y + r[5]! * z
      result[i + 2] = r[6]! * x + r[7]! * y + r[8]! * z
    }
  }
  return result
}

// xyz triples from the wind frame back to the model frame (R transposed). New array unless out is given; out may be the input.
export function toModelFrame(points: Float32Array, rotation: number[], out?: Float32Array): Float32Array {
  return apply(points, rotation, out, true)
}

// xyz triples from the model frame into the wind frame (R).
export function toWindFrame(points: Float32Array, rotation: number[], out?: Float32Array): Float32Array {
  return apply(points, rotation, out, false)
}
