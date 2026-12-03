import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import type { Obstacle } from '../lib/flowField'
import { analyticLines, numericLines, type LineBuffers } from '../lib/streamlineGeometry'
import { streamlineSeedsInSphere } from '../lib/streamlineSeeds'
import { SPHERE_RADIUS } from '../lib/windOrigin'
import type { SolvedFlow } from '../lib/useFlowField'

const MAX_SEEDS = 100
// seeds start on this plane in the wind frame, just inside the solver box and outside the sphere
const INLET_X = -3.8
// no model: a negligible obstacle far from the flow gives uniform straight streams
const NO_OBSTACLE: Obstacle = { center: [0, -100, 0], halfExtents: [0.01, 0.01, 0.01] }
const LINE_WIDTH = 1.5

type Props = {
  /** the solved flow around the real shape; null means use the first-draft ellipsoid flow */
  field: SolvedFlow | null
  /** the box the model fills in the wind frame, for the ellipsoid fallback and its seeds; null with no model */
  obstacle: Obstacle | null
  /** model frame to wind frame (windRotation), for the fallback lines */
  rotation: number[]
}

// Thin coloured lines that follow the air. Green is calm; yellow to red is air the model slows or speeds up.
// One draw call for all lines; they have a pixel width, so they stay readable at any distance.
export function Streamlines({ field, obstacle, rotation }: Props) {
  const size = useThree((s) => s.size)

  const buffers = useMemo<LineBuffers>(() => {
    if (field) return numericLines(field, streamlineSeedsInSphere(SPHERE_RADIUS, field.obstacle, MAX_SEEDS, INLET_X))
    return analyticLines(obstacle ?? NO_OBSTACLE, streamlineSeedsInSphere(SPHERE_RADIUS, obstacle, MAX_SEEDS, INLET_X), rotation)
  }, [field, obstacle, rotation])

  const material = useMemo(() => {
    const m = new LineMaterial({ linewidth: LINE_WIDTH, vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false })
    m.worldUnits = false
    return m
  }, [])
  const lines = useMemo(() => {
    const geometry = new LineSegmentsGeometry()
    geometry.setPositions(buffers.positions)
    geometry.setColors(buffers.colors)
    const segments = new LineSegments2(geometry, material)
    segments.frustumCulled = false
    return segments
  }, [buffers, material])

  useEffect(() => {
    material.resolution.set(size.width, size.height)
  }, [material, size.width, size.height])
  useEffect(() => () => lines.geometry.dispose(), [lines])
  useEffect(() => () => material.dispose(), [material])

  if (buffers.segments === 0) return null
  return <primitive object={lines} />
}
