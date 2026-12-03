import { useEffect, useMemo, useRef } from 'react'
import { BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, Quaternion, Vector3, type Mesh } from 'three'
import { Line } from '@react-three/drei'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { pointOnSphere, SPHERE_RADIUS, windFromPoint } from '../lib/windOrigin'
import { windDirectionInModelFrame } from '../lib/windDirection'

const AMBER = '#ffb347'
// the wind arrow: a thin shaft and a cone head, lit like the model so it reads as a solid
const ARROW_GAP = 0.15
const SHAFT = 0.9
const HEAD = 0.24
const STEPS = 72
// a pointer that moved more than this many pixels between press and release was an orbit drag, not a click
const DRAG_PIXELS = 5

// Meridians and parallels every 30 degrees, in the model frame (y is up).
function graticule(radius: number): BufferGeometry {
  const v: number[] = []
  const point = (lat: number, lon: number) => [
    radius * Math.cos(lat) * Math.cos(lon),
    radius * Math.sin(lat),
    radius * Math.cos(lat) * Math.sin(lon),
  ]
  for (let lat = -60; lat <= 60; lat += 30) {
    for (let i = 0; i < STEPS; i++) {
      v.push(...point((lat * Math.PI) / 180, (i / STEPS) * 2 * Math.PI), ...point((lat * Math.PI) / 180, ((i + 1) / STEPS) * 2 * Math.PI))
    }
  }
  for (let lon = 0; lon < 180; lon += 30) {
    for (let i = 0; i < STEPS; i++) {
      const a = (i / STEPS) * 2 * Math.PI
      const b = ((i + 1) / STEPS) * 2 * Math.PI
      const l = (lon * Math.PI) / 180
      v.push(...point(a, l), ...point(b, l))
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(v, 3))
  return g
}

function labelTexture(text: string): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 64
  const g = c.getContext('2d')!
  g.font = '600 30px ui-monospace, Consolas, monospace'
  g.fillStyle = '#8fb3cf'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, 64, 32)
  return new CanvasTexture(c)
}

const AXES: [string, [number, number, number]][] = [
  ['+X', [1, 0, 0]],
  ['-X', [-1, 0, 0]],
  ['+Y', [0, 1, 0]],
  ['-Y', [0, -1, 0]],
  ['+Z', [0, 0, 1]],
  ['-Z', [0, 0, -1]],
]

function AxisLabel({ text, direction }: { text: string; direction: [number, number, number] }) {
  const texture = useMemo(() => labelTexture(text), [text])
  useEffect(() => () => texture.dispose(), [texture])
  const at = direction.map((d) => d * (SPHERE_RADIUS + 0.28)) as [number, number, number]
  return (
    <sprite position={at} scale={[0.7, 0.35, 1]}>
      <spriteMaterial map={texture} transparent depthWrite={false} />
    </sprite>
  )
}

// The pointer event's target is the canvas.
function setCursor(target: EventTarget | null, cursor: string) {
  if (target instanceof HTMLElement) target.style.cursor = cursor
}

type Props = {
  azimuth: number
  elevation: number
  /** called with whole degrees when the user clicks or taps a point on the sphere */
  onPick: (azimuth: number, elevation: number) => void
}

// The room the model sits in: a faint sphere with a lat/long grid, axis labels, and a marker where the wind comes from.
// The sphere is the click target: the point under the pointer becomes the wind origin. The model stays fixed at the centre.
export function SphereRoom({ azimuth, elevation, onPick }: Props) {
  const gl = useThree((s) => s.gl)
  const ring = useRef<Mesh>(null)
  const grid = useMemo(() => graticule(SPHERE_RADIUS), [])
  useEffect(() => () => grid.dispose(), [grid])

  const marker = useMemo(() => pointOnSphere(azimuth, elevation, SPHERE_RADIUS), [azimuth, elevation])
  // the arrow starts a little inside the marker and points the way the wind blows, toward the centre
  const arrow = useMemo(() => {
    const wind = windDirectionInModelFrame(azimuth, elevation)
    const direction = new Vector3(wind[0], wind[1], wind[2]).normalize()
    const tail = new Vector3(marker[0], marker[1], marker[2]).addScaledVector(direction, ARROW_GAP)
    return { tail: tail.toArray(), quaternion: new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction) }
  }, [azimuth, elevation, marker])
  useEffect(() => {
    const canvas = gl.domElement
    return () => {
      canvas.style.cursor = ''
    }
  }, [gl])

  const pick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > DRAG_PIXELS) return
    const { azimuthDeg, elevationDeg } = windFromPoint([e.point.x, e.point.y, e.point.z])
    const az = Math.round(azimuthDeg)
    const el = Math.round(elevationDeg)
    // whole degrees; 0 rather than -0
    onPick(az + 0, el + 0)
  }
  const hover = (e: ThreeEvent<PointerEvent>) => {
    const r = ring.current
    if (!r) return
    r.visible = true
    r.position.copy(e.point)
    r.lookAt(e.point.x * 2, e.point.y * 2, e.point.z * 2)
    setCursor(e.nativeEvent.target, 'crosshair')
  }
  const leave = (e: ThreeEvent<PointerEvent>) => {
    if (ring.current) ring.current.visible = false
    setCursor(e.nativeEvent.target, '')
  }

  return (
    <group>
      {/* the sphere: front faces only, so a click always lands on the near side */}
      <mesh onClick={pick} onPointerMove={hover} onPointerOut={leave}>
        <sphereGeometry args={[SPHERE_RADIUS, 64, 48]} />
        <meshBasicMaterial color="#7fb2d6" transparent opacity={0.045} depthWrite={false} />
      </mesh>
      <mesh>
        <sphereGeometry args={[SPHERE_RADIUS, 64, 48]} />
        <meshBasicMaterial color="#0d141b" transparent opacity={0.35} depthWrite={false} side={DoubleSide} />
      </mesh>
      <lineSegments geometry={grid}>
        <lineBasicMaterial color="#4f7896" transparent opacity={0.35} depthWrite={false} />
      </lineSegments>

      {AXES.map(([text, direction]) => (
        <AxisLabel key={text} text={text} direction={direction} />
      ))}

      {/* hover ring: where a click would put the wind origin */}
      <mesh ref={ring} visible={false}>
        <ringGeometry args={[0.16, 0.22, 40]} />
        <meshBasicMaterial color="#e6f1fb" transparent opacity={0.9} depthWrite={false} side={DoubleSide} />
      </mesh>

      {/* where the wind comes from, and the way it blows */}
      <mesh position={marker}>
        <sphereGeometry args={[0.13, 20, 14]} />
        <meshBasicMaterial color={AMBER} />
      </mesh>
      <Line points={[marker, [0, 0, 0]]} color={AMBER} lineWidth={1} dashed dashSize={0.12} gapSize={0.12} transparent opacity={0.45} />
      <group position={arrow.tail as [number, number, number]} quaternion={arrow.quaternion}>
        <mesh position={[0, SHAFT / 2, 0]}>
          <cylinderGeometry args={[0.02, 0.02, SHAFT, 10]} />
          <meshStandardMaterial color={AMBER} emissive={AMBER} emissiveIntensity={0.5} roughness={0.5} />
        </mesh>
        <mesh position={[0, SHAFT + HEAD / 2, 0]}>
          <coneGeometry args={[0.07, HEAD, 16]} />
          <meshStandardMaterial color={AMBER} emissive={AMBER} emissiveIntensity={0.5} roughness={0.5} />
        </mesh>
      </group>
    </group>
  )
}
