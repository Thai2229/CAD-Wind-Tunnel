import { useEffect, useMemo } from 'react'
import { DoubleSide, Euler } from 'three'
import { applyPressureColors } from '../lib/cpColor'
import type { LoadedModel } from '../lib/loadModel'
import { TURNTABLE_TOP } from '../lib/tunnel'
import { rotatedHalfExtents, windDirectionInModelFrame } from '../lib/windDirection'

const COLOR: Record<string, string> = { true: '#ffffff', false: '#aab4be' }
const rad = (d: number) => (d * Math.PI) / 180

type Props = { model: LoadedModel; azimuth: number; elevation: number; showPressure: boolean }

// The tunnel is fixed; the model turns by R = Rz(elevation) * Ry(azimuth) about its own centre,
// like a model on a turntable and mount. Its geometry has the centre at (0, sy / 2, 0).
export function ModelMesh({ model, azimuth, elevation, showPressure }: Props) {
  const wind = useMemo(() => windDirectionInModelFrame(azimuth, elevation), [azimuth, elevation])
  const euler = useMemo(() => new Euler(0, rad(azimuth), rad(elevation), 'ZYX'), [azimuth, elevation])
  const [sx, sy, sz] = model.displaySize
  // lift so the rotated bounding box rests on the turntable
  const lift = rotatedHalfExtents([sx / 2, sy / 2, sz / 2], azimuth, elevation)[1]

  useEffect(() => {
    if (!showPressure) return
    for (const g of model.geometries) applyPressureColors(g, wind)
  }, [model, wind, showPressure])

  useEffect(() => {
    const geometries = model.geometries
    return () => {
      for (const g of geometries) g.dispose()
    }
  }, [model])

  return (
    <group position={[0, TURNTABLE_TOP + lift, 0]} rotation={euler}>
      <group position={[0, -sy / 2, 0]}>
        {model.geometries.map((g, i) => (
          <mesh key={i} geometry={g}>
            <meshStandardMaterial
              key={String(showPressure)}
              color={COLOR[String(showPressure)]}
              vertexColors={showPressure}
              roughness={0.55}
              metalness={0.25}
              side={DoubleSide}
            />
          </mesh>
        ))}
      </group>
    </group>
  )
}
