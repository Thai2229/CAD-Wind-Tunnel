import { useEffect, useMemo } from 'react'
import { DoubleSide } from 'three'
import { applyPressureColors } from '../lib/cpColor'
import type { LoadedModel } from '../lib/loadModel'
import { windDirectionInModelFrame } from '../lib/windDirection'

const COLOR: Record<string, string> = { true: '#ffffff', false: '#aab4be' }

type Props = { model: LoadedModel; azimuth: number; elevation: number; showPressure: boolean }

// The model is fixed at the centre of the sphere room; only the wind moves. The pressure colours come from the wind
// direction in the model's own frame, and the solved air goes around exactly this shape (the solver turns it into the
// wind frame, see buildFlowBody).
export function ModelMesh({ model, azimuth, elevation, showPressure }: Props) {
  const wind = useMemo(() => windDirectionInModelFrame(azimuth, elevation), [azimuth, elevation])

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
    <group>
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
  )
}
