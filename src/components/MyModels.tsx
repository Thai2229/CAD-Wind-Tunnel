import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { LengthUnit } from '../lib/aero'
import { cx } from '../lib/cx'
import { createModelsClient } from '../lib/modelsClient'
import {
  UNITS,
  canSave,
  defaultName,
  displayStatus,
  formatSize,
  openSaved,
  slotsLabel,
  sortModels,
  validateName,
  type SavedModel,
} from '../lib/modelsView'

const client = createModelsClient()

type Note = { text: string; error: boolean }

// Shown only while signed in. Nothing leaves the browser unless Save is pressed.
export function MyModels({ file, unit, onOpen }: { file: File | null; unit: LengthUnit; onOpen: (file: File, unit: LengthUnit) => void }) {
  const [models, setModels] = useState<SavedModel[] | null>(null)
  const [note, setNote] = useState<Note | null>(null)
  const [busy, setBusy] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [confirming, setConfirming] = useState<string | null>(null)
  // id of the element to focus once the inline UI has closed and nothing is busy; the list heading if it is gone
  const focusNext = useRef<string | null>(null)

  useEffect(() => {
    if (busy || focusNext.current === null) return
    const el = document.getElementById(focusNext.current) ?? document.getElementById('my-models-title')
    focusNext.current = null
    el?.focus()
  }, [busy, renaming, confirming, models])

  const closeRename = (id: string) => {
    focusNext.current = `rename-btn-${id}`
    setRenaming(null)
  }
  const closeConfirm = (id: string) => {
    focusNext.current = `delete-btn-${id}`
    setConfirming(null)
  }

  const refresh = async () => {
    const r = await client.list()
    if (r.ok) setModels(r.models)
    else setNote({ text: r.message, error: true })
  }

  useEffect(() => {
    let alive = true
    void client.list().then((r) => {
      if (!alive) return
      if (r.ok) setModels(r.models)
      else setNote({ text: r.message, error: true })
    })
    return () => {
      alive = false
    }
  }, [])

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setNote(null)
    try {
      await work()
    } finally {
      setBusy(false)
    }
  }

  const replace = (model: SavedModel) => setModels((all) => all && all.map((m) => (m.id === model.id ? model : m)))

  const save = () =>
    run(async () => {
      if (!file) return
      const r = await client.save(file, { name: defaultName(file.name), unit })
      if (r.ok) setNote({ text: `Saved ${r.model.name}.`, error: false })
      else setNote({ text: r.message, error: true })
      await refresh()
    })

  const open = (model: SavedModel) =>
    run(async () => {
      const r = await client.open(model)
      if (r.ok) onOpen(openSaved(model, r.blob), r.unit)
      else setNote({ text: r.message, error: true })
    })

  const submitRename = (e: FormEvent, model: SavedModel) => {
    e.preventDefault()
    if (busy) return
    const name = validateName(draft)
    if (!name.ok) {
      setNote({ text: name.message, error: true })
      return
    }
    void run(async () => {
      const r = await client.rename(model.id, name.name)
      if (r.ok) {
        replace(r.model)
        closeRename(model.id)
      } else setNote({ text: r.message, error: true })
    })
  }

  const changeUnit = (model: SavedModel, next: LengthUnit) =>
    run(async () => {
      const r = await client.setUnit(model.id, next)
      if (r.ok) replace(r.model)
      else setNote({ text: r.message, error: true })
    })

  const remove = (model: SavedModel) =>
    run(async () => {
      const r = await client.remove(model.id)
      if (r.ok) setNote({ text: `Deleted ${model.name}.`, error: false })
      else setNote({ text: r.message, error: true })
      await refresh()
      closeConfirm(model.id)
    })

  const loadFailed = models === null && note !== null
  const can = canSave(models, file, loadFailed)
  const rows = sortModels(models ?? [])

  return (
    <section className="group" aria-labelledby="my-models-title">
      <h2 id="my-models-title" tabIndex={-1}>
        My models
      </h2>
      {models && <p className="muted models-count">{slotsLabel(models)}</p>}
      <button type="button" className="btn btn-primary btn-wide models-btn" onClick={() => void save()} disabled={busy || !can.ok}>
        Save current model
      </button>
      {!can.ok && (models || loadFailed) && <p className="hint">{can.message}</p>}
      {note && (
        <p className={cx('notice', note.error && 'form-error')} role={note.error ? 'alert' : 'status'}>
          {note.text}
        </p>
      )}
      {loadFailed && (
        <button type="button" className="btn models-btn" onClick={() => void run(refresh)} disabled={busy}>
          Try again
        </button>
      )}
      {models === null && !note && <p className="muted">Loading your models...</p>}
      {models && models.length === 0 && <p className="muted">Nothing saved yet.</p>}
      {rows.length > 0 && (
        <ul className="models-list">
          {rows.map((m) => {
            const status = displayStatus(m)
            return (
              <li key={m.id} className="models-row">
                {renaming === m.id && (
                  <form onSubmit={(e) => submitRename(e, m)} className="models-rename">
                    <label htmlFor={`rename-${m.id}`} className="visually-hidden">
                      New name for {m.name}
                    </label>
                    <input
                      id={`rename-${m.id}`}
                      type="text"
                      value={draft}
                      autoFocus
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') closeRename(m.id)
                      }}
                    />
                    <button type="submit" className="btn models-btn" disabled={busy}>
                      Save name
                    </button>
                    <button type="button" className="btn models-btn" onClick={() => closeRename(m.id)}>
                      Cancel
                    </button>
                  </form>
                )}
                {renaming !== m.id && <p className="models-name">{m.name}</p>}
                <p className="muted models-meta">
                  {status.label} · {m.extension} · {formatSize(m.sizeBytes)}
                </p>
                {confirming === m.id && (
                  <div className="models-actions" role="group" aria-label={`Delete ${m.name}?`}>
                    <button type="button" id={`delete-confirm-${m.id}`} className="btn models-btn models-danger" onClick={() => void remove(m)} disabled={busy}>
                      Delete {m.name}
                    </button>
                    <button type="button" className="btn models-btn" onClick={() => closeConfirm(m.id)}>
                      Keep it
                    </button>
                  </div>
                )}
                {confirming !== m.id && (
                  <div className="models-actions">
                    {status.canOpen && (
                      <>
                        <button type="button" className="btn models-btn" aria-label={`Open ${m.name}`} onClick={() => void open(m)} disabled={busy}>
                          Open
                        </button>
                        <button
                          type="button"
                          className="btn models-btn"
                          id={`rename-btn-${m.id}`}
                          aria-label={`Rename ${m.name}`}
                          onClick={() => {
                            setConfirming(null)
                            setRenaming(m.id)
                            setDraft(m.name)
                          }}
                          disabled={busy}
                        >
                          Rename
                        </button>
                        <select
                          className="models-unit"
                          aria-label={`Unit for ${m.name}`}
                          value={m.unit}
                          disabled={busy}
                          onChange={(e) => void changeUnit(m, e.target.value as LengthUnit)}
                        >
                          {UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                    <button
                      type="button"
                      id={`delete-btn-${m.id}`}
                      className="btn models-btn"
                      aria-label={`Delete ${m.name}`}
                      onClick={() => {
                        setRenaming(null)
                        focusNext.current = `delete-confirm-${m.id}`
                        setConfirming(m.id)
                      }}
                      disabled={busy}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
