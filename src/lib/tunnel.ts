// Test section in scene units: wind along +X, floor at y = 0.
export const SECTION = { L: 16, W: 5, H: 4 }
export const TURNTABLE_RADIUS = 2.2
export const TURNTABLE_TOP = 0.08

// Largest circumscribed radius (half the box diagonal) a displayed model may have. The model turns about its own
// centre at any azimuth and elevation, so a diagonal can point straight up or sideways; keeping the radius below this
// means it never touches the floor, ceiling or side walls at any angle. 0.1 margin each side.
export const MODEL_MAX_RADIUS = Math.min((SECTION.H - TURNTABLE_TOP - 0.2) / 2, SECTION.W / 2 - 0.1)
