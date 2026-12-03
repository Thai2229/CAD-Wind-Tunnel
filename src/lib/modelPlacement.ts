import type { Vec3 } from './flowField'
import { TURNTABLE_TOP } from './tunnel'
import { rotatedHalfExtents } from './windDirection'

export type Placement = {
  /** where the model's centre sits in tunnel coordinates (the outer group's position) */
  position: Vec3
  /** Euler angles in radians, order 'ZYX': elevation about z applied after azimuth about y */
  rotation: Vec3
  /** offset from the geometry origin (bottom centre) to its centre, applied before the rotation (the inner group's position) */
  pivot: Vec3
  /** column-major 4x4 taking geometry coordinates to tunnel coordinates: T(position) * R * T(pivot) */
  matrix: number[]
  /** half extents of the rotated box's world-aligned bounding box */
  halfExtents: Vec3
}

const rad = (d: number) => (d * Math.PI) / 180

// The one place that says where a model sits in the tunnel. The scene draws it with position, rotation and pivot, and
// the flow solver builds its solid body with matrix, so the two cannot disagree. The geometry is centred in x and z
// and stands on y = 0 (the loader's convention); it turns about its own centre and is lifted so the rotated box rests
// on the turntable.
export function modelPlacement(displaySize: Vec3, azimuthDeg: number, elevationDeg: number): Placement {
  const [sx, sy, sz] = displaySize
  const halfExtents = rotatedHalfExtents([sx / 2, sy / 2, sz / 2], azimuthDeg, elevationDeg)
  const position: Vec3 = [0, TURNTABLE_TOP + halfExtents[1], 0]
  const pivot: Vec3 = [0, -sy / 2, 0]
  const a = rad(azimuthDeg)
  const b = rad(elevationDeg)
  const ca = Math.cos(a)
  const sa = Math.sin(a)
  const cb = Math.cos(b)
  const sb = Math.sin(b)
  // R = Rz(b) * Ry(a), row by row
  const r00 = cb * ca, r01 = -sb, r02 = cb * sa
  const r10 = sb * ca, r11 = cb, r12 = sb * sa
  const r20 = -sa, r21 = 0, r22 = ca
  const matrix = [
    r00, r10, r20, 0,
    r01, r11, r21, 0,
    r02, r12, r22, 0,
    position[0] + r00 * pivot[0] + r01 * pivot[1] + r02 * pivot[2],
    position[1] + r10 * pivot[0] + r11 * pivot[1] + r12 * pivot[2],
    position[2] + r20 * pivot[0] + r21 * pivot[1] + r22 * pivot[2],
    1,
  ]
  return { position, rotation: [0, a, b], pivot, matrix, halfExtents }
}
