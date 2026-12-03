import { STRESS_LEGEND, stressColor } from '../lib/stress'

const stops = Array.from({ length: 9 }, (_, i) => {
  const [r, g, b] = stressColor(i / 8)
  return `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)}) ${Math.round((i / 8) * 100)}%`
})

// The colour scale of the streamlines.
export function StressLegend() {
  return (
    <div className="legend">
      <div className="legend-bar" style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }} />
      <div className="legend-ticks">
        {STRESS_LEGEND.map((step) => (
          <span key={step.label}>{step.label}</span>
        ))}
      </div>
      <div className="legend-caption">
        Line colour shows how much the model changes the air speed there: green is calm, red is strongly slowed or sped up.
      </div>
    </div>
  )
}
