import { Suspense, lazy, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { windFrameObstacle } from './lib/flowBody'
import { useFlowField } from './lib/useFlowField'
import { TunnelScene } from './components/TunnelScene'
import { ControlPanel, type Readouts } from './components/ControlPanel'
import { UploadOverlay } from './components/UploadOverlay'
import { dragForce, dynamicPressure, reynoldsNumber, unitToMeters, type LengthUnit } from './lib/aero'
import type { Obstacle, Vec3 } from './lib/flowField'
import { loadModel, suggestedUnit, type LoadedModel } from './lib/loadModel'
import { fetchAuthConfig, type AuthConfig } from './lib/authConfig'
import { AccountBoundary } from './components/AccountBoundary'
import { validateUpload } from './lib/validateUpload'
import { cx } from './lib/cx'
import { frontalAreaFromBoxRotation, lengthAlongWind, windDirectionInModelFrame } from './lib/windDirection'
import './App.css'

// The account UI (and the auth client) is only loaded when the server reports that sign-in is set up.
const AccountPanel = lazy(() => import('./components/AccountPanel'))

function fmt(n: number, digits: number): string {
  return n.toFixed(digits)
}

export default function App() {
  const [model, setModel] = useState<LoadedModel | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [speed, setSpeed] = useState(25)
  const [azimuth, setAzimuth] = useState(0)
  const [elevation, setElevation] = useState(0)
  const [unit, setUnit] = useState<LengthUnit>('mm')
  const [cd, setCd] = useState(1)
  const [showStreamlines, setShowStreamlines] = useState(true)
  const [showPressure, setShowPressure] = useState(true)
  // the first click on the sphere has happened, so the hint can go
  const [picked, setPicked] = useState(false)
  // the last wind change was a click or a preset (solve at once), not a slider drag (wait for it to settle)
  const [discrete, setDiscrete] = useState(true)
  const changeWind = (a: number, e: number, isDiscrete: boolean) => {
    if (a === azimuth && e === elevation) return
    setAzimuth(a)
    setElevation(e)
    setDiscrete(isDiscrete)
  }
  const input = useRef<HTMLInputElement>(null)
  const requestId = useRef(0)
  const abort = useRef<AbortController | null>(null)
  // undefined while /api/auth-config is being asked; null (and nothing rendered) if sign-in is not set up or the server is down
  const [authConfig, setAuthConfig] = useState<AuthConfig | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    void fetchAuthConfig().then((config) => {
      if (alive) setAuthConfig(config)
    })
    return () => {
      alive = false
    }
  }, [])

  // the file behind the loaded model, so Save can send it
  const [sourceFile, setSourceFile] = useState<File | null>(null)
  const handleFiles = async (files: ArrayLike<File>, savedUnit?: LengthUnit) => {
    const result = validateUpload(files)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setError(null)
    setLoading(true)
    requestId.current += 1
    const id = requestId.current
    // terminate a stale STEP/IGES parse right away
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    try {
      const loaded = await loadModel(result.file, result.extension, { signal: controller.signal })
      if (id !== requestId.current) return
      setModel(loaded)
      setSourceFile(result.file)
      let nextUnit = suggestedUnit(result.extension)
      if (savedUnit) nextUnit = savedUnit
      setUnit(nextUnit)
    } catch (e) {
      if (id !== requestId.current || (e instanceof DOMException && e.name === 'AbortError')) return
      let message = 'Could not read this file.'
      if (e instanceof Error) message = e.message
      setError(message)
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    void handleFiles(e.dataTransfer.files)
  }

  // the flow sees the model's bounding box turned into the wind frame (the wind blows along +x there)
  const obstacle = useMemo<Obstacle | null>(() => {
    if (!model) return null
    return windFrameObstacle(model.displaySize, azimuth, elevation)
  }, [model, azimuth, elevation])

  // the airflow around the real shape, solved in a background worker after the angles settle
  const flow = useFlowField(model, azimuth, elevation, discrete)

  let proportions: Vec3 | null = null
  if (model) proportions = model.displaySize

  const q = dynamicPressure(speed)
  let readouts: Readouts = { size: '—', frontalArea: '—', dynamicPressure: fmt(q, 1), drag: '—', reynolds: '—' }
  if (model) {
    const k = unitToMeters(unit)
    const size: Vec3 = [model.rawSize[0] * k, model.rawSize[1] * k, model.rawSize[2] * k]
    const area = frontalAreaFromBoxRotation(size, azimuth, elevation)
    const length = lengthAlongWind(size, windDirectionInModelFrame(azimuth, elevation))
    readouts = {
      size: size.map((v) => fmt(v, 3)).join(' × '),
      frontalArea: fmt(area, 4),
      dynamicPressure: fmt(q, 1),
      drag: fmt(dragForce({ speed, cd, frontalArea: area }), 2),
      reynolds: reynoldsNumber(speed, length).toExponential(2),
    }
  }

  let account = null
  // reserve the account section's height while the probe is pending, so the panel does not jump when it answers;
  // dropped again as soon as the probe fails, so the anonymous layout is unchanged
  if (authConfig === undefined) account = <div className="account-placeholder" aria-hidden="true" />
  if (authConfig) {
    account = (
      <AccountBoundary>
        <Suspense fallback={null}>
          <AccountPanel config={authConfig} file={sourceFile} unit={unit} onOpen={(f, u) => void handleFiles([f], u)} />
        </Suspense>
      </AccountBoundary>
    )
  }

  return (
    <div className="app">
      <main
        className={cx('viewport', dragging && 'is-dragging')}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragging(false)
        }}
        onDrop={onDrop}
      >
        <TunnelScene
          model={model}
          obstacle={obstacle}
          flow={flow.field}
          hideStreamlines={flow.state === 'computing' && flow.field === null}
          azimuth={azimuth}
          elevation={elevation}
          onPick={(a, e) => {
            changeWind(a, e, true)
            setPicked(true)
          }}
          showStreamlines={showStreamlines}
          showPressure={showPressure}
        />
        <div className="wind-chip">
          <p className="wind-chip-main" role="status" aria-live="polite">
            Wind from: azimuth {Math.round(azimuth)} degrees, elevation {Math.round(elevation)} degrees
          </p>
          {!picked && <p className="wind-chip-hint">Click or tap the sphere to set where the wind comes from. Drag to look around.</p>}
        </div>
        <UploadOverlay
          hasModel={model !== null}
          loading={loading}
          error={error}
          dragging={dragging}
          onBrowse={() => input.current?.click()}
        />
        <input
          ref={input}
          type="file"
          hidden
          accept=".stl,.obj,.glb,.ply,.step,.stp,.iges,.igs"
          onChange={(e) => {
            void handleFiles(e.target.files ?? [])
            e.target.value = ''
          }}
        />
      </main>
      <ControlPanel
        account={account}
        fileName={model && model.name}
        onRemove={() => {
          requestId.current += 1
          abort.current?.abort()
          setLoading(false)
          setModel(null)
          setSourceFile(null)
          setError(null)
        }}
        onBrowse={() => input.current?.click()}
        speed={speed}
        setSpeed={setSpeed}
        azimuth={azimuth}
        elevation={elevation}
        setWind={changeWind}
        proportions={proportions}
        unit={unit}
        setUnit={setUnit}
        cd={cd}
        setCd={setCd}
        showStreamlines={showStreamlines}
        setShowStreamlines={setShowStreamlines}
        flowState={flow.state}
        showPressure={showPressure}
        setShowPressure={setShowPressure}
        readouts={readouts}
      />
    </div>
  )
}
