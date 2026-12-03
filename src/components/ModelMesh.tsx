import { useEffect, useMemo } from 'react'
import { DoubleSide, Euler } from 'three'
import { applyPressureColors } from '../lib/cpColor'
import type { LoadedModel } from '../lib/loadModel'
import { modelPlacement } from '../lib/modelPlacement'
import { windDirectionInModelFrame } from '../lib/windDirection'

const COLOR: Record<string, string> = { true: '#ffffff', false: '#aab4be' }

type Props = { model: LoadedModel; azimuth: number; elevation: number; showPressure: boolean }

// The tunnel is fixed; the model turns about its own centre, like a model on a turntable and mount.
// Where it sits comes from modelPlacement, the same function the flow solver uses, so the solved air
// goes around exactly what is drawn.
export function ModelMesh({ model, azimuth, elevation, showPressure }: Props) {
  const wind = useMemo(() => windDirectionInModelFrame(azimuth, elevation), [azimuth, elevation])
  const placement = useMemo(() => modelPlacement(model.displaySize, azimuth, elevation), [model, azimuth, elevation])
  const euler = useMemo(
    () => new Euler(placement.rotation[0], placement.rotation[1], placement.rotation[2], 'ZYX'),
    [placement],
  )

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
    <group position={placement.position} rotation={euler}>
      <group position={placement.pivot}>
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
