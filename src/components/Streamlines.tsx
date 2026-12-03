import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import type { Obstacle } from '../lib/flowField'
import { analyticLines, numericLines, type LineBuffers } from '../lib/streamlineGeometry'
import { streamlineSeeds } from '../lib/streamlineSeeds'
import { SECTION } from '../lib/tunnel'
import type { SolvedFlow } from '../lib/useFlowField'

const MAX_SEEDS = 100
const LINE_WIDTH = 1.5

type Props = {
  /** the solved flow around the real shape; null means use the first-draft ellipsoid flow */
  field: SolvedFlow | null
  /** the box the model fills, for the ellipsoid fallback and its seeds */
  obstacle: Obstacle
}

// Thin coloured lines that follow the air. Green is calm; yellow to red is air the model slows or speeds up.
// One draw call for all lines; they have a pixel width, so they stay readable at any distance.
export function Streamlines({ field, obstacle }: Props) {
  const size = useThree((s) => s.size)

  const buffers = useMemo<LineBuffers>(() => {
    if (field) return numericLines(field, streamlineSeeds(SECTION, field.obstacle, MAX_SEEDS))
    const hasBody = obstacle.center[1] > 0
    let body: Obstacle | null = null
    if (hasBody) body = obstacle
    return analyticLines(obstacle, streamlineSeeds(SECTION, body, MAX_SEEDS))
  }, [field, obstacle])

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
