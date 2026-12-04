// How far back the camera stands to frame the whole sphere (radius 3, fov 40). A window taller than wide needs more
// distance so the sphere's width still fits. `narrow` is the class: the camera only reframes when it changes, so
// resizing by a few pixels never undoes the user's orbit.
export const WIDE_DISTANCE = 10.5
// the orbit controls' range
const MIN_DISTANCE = 4.5
const MAX_DISTANCE = 20

export function framingFor(aspect: number): { distance: number; narrow: boolean } {
  if (!Number.isFinite(aspect) || aspect >= 1) return { distance: WIDE_DISTANCE, narrow: false }
  // shortcut: a zero or negative aspect gets the farthest view, not a real fit
  const distance = Math.min(MAX_DISTANCE, WIDE_DISTANCE / Math.max(aspect, 1e-6))
  return { distance: Math.max(MIN_DISTANCE, distance), narrow: true }
}
