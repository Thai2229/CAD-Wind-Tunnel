import type { Vec3 } from '../lib/flowField'

type DialProps = { title: string; label: string; w: number; h: number; angle: number }

const SIZE = 120
const HEIGHT = 132
const CY = 58
const MAX_SIDE = 62

// One mini dial: a fixed wind arrow from the left and the model's outline turned by the angle (degrees).
// Screen y points down, so a positive three.js rotation (counter-clockwise seen from above or the side) is rotate(-angle).
function Dial({ title, label, w, h, angle }: DialProps) {
  const scale = MAX_SIDE / Math.max(w, h, 1e-9)
  const rw = Math.max(w * scale, 3)
  const rh = Math.max(h * scale, 3)
  const c = SIZE / 2
  const cy = CY
  return (
    <svg viewBox={`0 0 ${SIZE} ${HEIGHT}`} className="wind-dial" role="img" aria-label={label}>
      <circle cx={c} cy={cy} r="54" fill="none" stroke="var(--line)" strokeWidth="1" />
      <line x1={c} y1="4" x2={c} y2="10" stroke="var(--muted)" strokeWidth="1" />
      <line x1="8" y1="24" x2="44" y2="24" stroke="var(--accent)" strokeWidth="1.5" />
      <polygon points="44,20 52,24 44,28" fill="var(--accent)" />
      <g transform={`rotate(${-angle} ${c} ${cy})`}>
        <rect x={c - rw / 2} y={cy - rh / 2} width={rw} height={rh} fill="var(--field)" stroke="var(--muted)" strokeWidth="1.5" />
        <line x1={c} y1={cy} x2={c + rw / 2} y2={cy} stroke="var(--accent)" strokeWidth="1" />
      </g>
      <text x={c} y="128" textAnchor="middle" className="wind-dial-title">
        {title}
      </text>
    </svg>
  )
}

type Props = { azimuth: number; elevation: number; proportions: Vec3 | null }

// Top view (x/z) and side view (x/y) of the wind against the model: the model is drawn turned the way it is relative to
// the wind, which is the same picture as the wind arriving from the clicked point.
export function WindInset({ azimuth, elevation, proportions }: Props) {
  let p: Vec3 = [2, 1, 1]
  if (proportions) p = proportions
  return (
    <figure className="wind-inset">
      <div className="wind-dials">
        <Dial title="Top view" label={`Top view, wind arriving from azimuth ${Math.round(azimuth)} degrees`} w={p[0]} h={p[2]} angle={azimuth} />
        <Dial title="Side view" label={`Side view, wind arriving from elevation ${Math.round(elevation)} degrees`} w={p[0]} h={p[1]} angle={elevation} />
      </div>
      <figcaption className="hint">
        Wind arriving from azimuth {Math.round(azimuth)} degrees, elevation {Math.round(elevation)} degrees
      </figcaption>
    </figure>
  )
}
