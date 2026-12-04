import type { Vec3 } from './flowField'

// The sphere room the model sits in. The wind comes from a point on this sphere.
export const SPHERE_RADIUS = 3

const DEG = 180 / Math.PI

// Azimuth and elevation (degrees) of the wind that comes from point p on the sphere, so the wind blows from p to the
// centre. p is in the model frame, where the wind direction for (azimuth, elevation) is
// [cos el cos az, -sin el, cos el sin az] (see windDirectionInModelFrame). Azimuth is in (-180, 180], and 0 at the
// poles; bad input gives 0, 0.
export function windFromPoint(p: Vec3): { azimuthDeg: number; elevationDeg: number } {
  const bad = { azimuthDeg: 0, elevationDeg: 0 }
  if (!Array.isArray(p) || p.length !== 3 || !p.every((v) => typeof v === 'number' && Number.isFinite(v))) return bad
  const length = Math.hypot(p[0], p[1], p[2])
  if (length === 0) return bad
  const elevationDeg = Math.asin(Math.min(1, Math.max(-1, p[1] / length))) * DEG
  // the wind is -p / |p|, so its horizontal part is (-p.x, -p.z); the + 0 turns -0 into 0
  const horizontal = Math.hypot(p[0], p[2])
  if (horizontal < 1e-9 * length) return { azimuthDeg: 0, elevationDeg }
  let azimuthDeg = Math.atan2(-p[2] + 0, -p[0] + 0) * DEG
  if (azimuthDeg <= -180) azimuthDeg += 360
  return { azimuthDeg, elevationDeg }
}

// The point on the sphere the wind with this azimuth and elevation comes from: minus the wind direction times the radius.
export function pointOnSphere(azimuthDeg: number, elevationDeg: number, radius: number = SPHERE_RADIUS): Vec3 {
  const a = azimuthDeg / DEG
  const b = elevationDeg / DEG
  return [-radius * Math.cos(b) * Math.cos(a), radius * Math.sin(b), -radius * Math.cos(b) * Math.sin(a)]
}
