import { useEffect, useMemo } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import type { Obstacle } from '../lib/flowField'
import type { SolvedFlow } from '../lib/useFlowField'
import type { LoadedModel } from '../lib/loadModel'
import { windRotation } from '../lib/windFrame'
import { SphereRoom } from './SphereRoom'
import { ModelMesh } from './ModelMesh'
import { Streamlines } from './Streamlines'

type Props = {
  model: LoadedModel | null
  /** the box the model fills in the wind frame (for the ellipsoid fallback lines); null with no model */
  obstacle: Obstacle | null
  /** the solved airflow around the real shape, or null */
  flow: SolvedFlow | null
  /** hide the lines (the first solve for a model is still running) */
  hideStreamlines: boolean
  azimuth: number
  elevation: number
  /** the user clicked a point on the sphere: the wind now comes from there */
  onPick: (azimuth: number, elevation: number) => void
  showStreamlines: boolean
  showPressure: boolean
}

const FOV = 40
// A three-quarter view from above on the side the default wind comes from (-x), looking at the middle of the sphere.
const VIEW = [-0.55, 0.42, 0.72] as const
// Distance at which the sphere (radius 3) fills the shorter side of a wide window with some margin.
const WIDE_DISTANCE = 10.5

// Frames the whole sphere: further back when the window is taller than wide, so its width still fits.
function FitCamera() {
  const camera = useThree((s) => s.camera)
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height))
  useEffect(() => {
    let distance = WIDE_DISTANCE
    if (aspect < 1) distance = WIDE_DISTANCE / aspect
    const length = Math.hypot(VIEW[0], VIEW[1], VIEW[2])
    camera.position.set((VIEW[0] / length) * distance, (VIEW[1] / length) * distance, (VIEW[2] / length) * distance)
    camera.lookAt(0, 0, 0)
  }, [camera, aspect])
  return null
}

export function TunnelScene(props: Props) {
  const rotation = useMemo(() => windRotation(props.azimuth, props.elevation), [props.azimuth, props.elevation])
  return (
    <Canvas camera={{ position: [6.5, 4.4, 6.9], fov: FOV }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
      <hemisphereLight args={['#bcd6ee', '#10151b', 0.9]} />
      <directionalLight position={[-4, 9, 6]} intensity={1.6} />
      <SphereRoom azimuth={props.azimuth} elevation={props.elevation} onPick={props.onPick} />
      {props.model && (
        <ModelMesh model={props.model} azimuth={props.azimuth} elevation={props.elevation} showPressure={props.showPressure} />
      )}
      {props.showStreamlines && !props.hideStreamlines && (
        <Streamlines field={props.flow} obstacle={props.obstacle} rotation={rotation} />
      )}
      <OrbitControls target={[0, 0, 0]} enableDamping minDistance={4.5} maxDistance={20} />
      <FitCamera />
    </Canvas>
  )
}
