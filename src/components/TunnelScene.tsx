import { useEffect, useMemo } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import type { Obstacle } from '../lib/flowField'
import type { SolvedFlow } from '../lib/useFlowField'
import type { LoadedModel } from '../lib/loadModel'
import { framingFor } from '../lib/cameraFraming'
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
// Frames the whole sphere. It only moves the camera when the window switches between wide and narrow (a phone turned),
// so a small resize never undoes the user's orbit.
function FitCamera() {
  const camera = useThree((s) => s.camera)
  const get = useThree((s) => s.get)
  const narrow = useThree((s) => framingFor(s.size.width / Math.max(1, s.size.height)).narrow)
  useEffect(() => {
    const { size } = get()
    const { distance } = framingFor(size.width / Math.max(1, size.height))
    const length = Math.hypot(VIEW[0], VIEW[1], VIEW[2])
    camera.position.set((VIEW[0] / length) * distance, (VIEW[1] / length) * distance, (VIEW[2] / length) * distance)
    camera.lookAt(0, 0, 0)
  }, [camera, get, narrow])
  return null
}

export function TunnelScene(props: Props) {
  const rotation = useMemo(() => windRotation(props.azimuth, props.elevation), [props.azimuth, props.elevation])
  return (
    <div className="scene" role="group" aria-label="Sphere room. Click to set where the wind comes from. The sliders below do the same.">
    <Canvas camera={{ position: [6.5, 4.4, 6.9], fov: FOV }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
      <hemisphereLight args={['#bcd6ee', '#10151b', 0.9]} />
      <directionalLight position={[-4, 9, 6]} intensity={1.6} />
      <SphereRoom azimuth={props.azimuth} elevation={props.elevation} onPick={props.onPick} />
      {props.model && (
        <ModelMesh model={props.model} azimuth={props.azimuth} elevation={props.elevation} showPressure={props.showPressure} />
      )}
      {props.showStreamlines && !props.hideStreamlines && props.model && props.obstacle && (
        <Streamlines field={props.flow} obstacle={props.obstacle} rotation={rotation} />
      )}
      <OrbitControls target={[0, 0, 0]} enableDamping minDistance={4.5} maxDistance={20} />
      <FitCamera />
    </Canvas>
    </div>
  )
}
