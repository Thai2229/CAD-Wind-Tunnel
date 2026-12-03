import type { Vec3 } from './flowField'

const rad = (d: number) => (d * Math.PI) / 180

// The model is fixed and the wind comes from (azimuth, elevation); the wind frame is the model turned by R = Rz(pitch) * Ry(yaw), three.js conventions,
// with yaw = azimuth and pitch = elevation. These helpers work from the rows of R.

// Wind direction in the model's own frame: R^T * [1, 0, 0], which is the first row of R.
export function windDirectionInModelFrame(azimuthDeg: number, elevationDeg: number): Vec3 {
  const a = rad(azimuthDeg)
  const b = rad(elevationDeg)
  return [Math.cos(b) * Math.cos(a), -Math.sin(b), Math.cos(b) * Math.sin(a)]
}

// Half extents of the rotated box's world-aligned bounding box: |R| * half.
export function rotatedHalfExtents(half: Vec3, yawDeg: number, pitchDeg: number): Vec3 {
  const ca = Math.cos(rad(yawDeg))
  const sa = Math.sin(rad(yawDeg))
  const cb = Math.cos(rad(pitchDeg))
  const sb = Math.sin(rad(pitchDeg))
  return [
    Math.abs(cb * ca) * half[0] + Math.abs(sb) * half[1] + Math.abs(cb * sa) * half[2],
    Math.abs(sb * ca) * half[0] + Math.abs(cb) * half[1] + Math.abs(sb * sa) * half[2],
    Math.abs(sa) * half[0] + Math.abs(ca) * half[2],
  ]
}

// Area of the box's shadow on a plane facing the wind: each face area times |wind component along its normal|.
export function frontalAreaFromBoxRotation(size: Vec3, yawDeg: number, pitchDeg: number): number {
  const w = windDirectionInModelFrame(yawDeg, pitchDeg)
  return size[1] * size[2] * Math.abs(w[0]) + size[0] * size[2] * Math.abs(w[1]) + size[0] * size[1] * Math.abs(w[2])
}

// Extent of the box along the (normalized) wind direction, in the model frame.
export function lengthAlongWind(size: Vec3, wind: Vec3): number {
  const len = Math.sqrt(wind[0] * wind[0] + wind[1] * wind[1] + wind[2] * wind[2])
  if (len === 0) return 0
  return (size[0] * Math.abs(wind[0]) + size[1] * Math.abs(wind[1]) + size[2] * Math.abs(wind[2])) / len
}
