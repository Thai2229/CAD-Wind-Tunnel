import { describe, expect, it } from 'vitest'
import { MAX_SAVED_MODELS, canSave, defaultName, displayStatus, formatSize, openSaved, slotsLabel, sortModels, validateName, type SavedModel } from './modelsView'
import { validateUpload } from './validateUpload'
import { suggestedUnit } from './loadModel'

function m(id: string, over: Partial<SavedModel> = {}): SavedModel {
  return { id, name: id, extension: '.stl', sizeBytes: 10, unit: 'mm', status: 'ready', createdAt: '2026-01-01T00:00:00Z', ...over }
}
const many = (n: number, over: Partial<SavedModel> = {}) => Array.from({ length: n }, (_, i) => m('m' + i, over))
const loaded = new File([new Uint8Array(4)], 'wing.stl')

describe('slotsLabel', () => {
  it.each([[0, '0 of 5 saved'], [3, '3 of 5 saved'], [5, '5 of 5 saved']])('%i models', (n, label) => {
    expect(slotsLabel(many(n))).toBe(label)
  })
  it('counts pending and failed rows', () => {
    expect(slotsLabel([m('a', { status: 'pending' }), m('b', { status: 'failed' })])).toBe('2 of 5 saved')
  })
  it('limit constant is 5', () => {
    expect(MAX_SAVED_MODELS).toBe(5)
  })
})

describe('canSave', () => {
  it('allows saving with a loaded model, signed in, under the limit', () => {
    expect(canSave(many(4), loaded)).toEqual({ ok: true })
  })
  it('allows the very first save', () => {
    expect(canSave([], loaded)).toEqual({ ok: true })
  })
  it('disables at 5 models with a message to delete one', () => {
    const r = canSave(many(5), loaded)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message.toLowerCase()).toContain('delete')
  })
  it('counts pending and failed rows toward the limit', () => {
    const rows = [m('a'), m('b'), m('c', { status: 'pending' }), m('d', { status: 'failed' }), m('e', { status: 'failed' })]
    expect(canSave(rows, loaded).ok).toBe(false)
  })
  it('disables with no loaded model', () => {
    const r = canSave(many(1), null)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message.length).toBeGreaterThan(5)
  })
  it('disables when signed out (models is null) and says so', () => {
    const r = canSave(null, loaded)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message.toLowerCase()).toContain('sign in')
  })
  it('says the list could not be loaded when the load failed, not sign in', () => {
    const r = canSave(null, loaded, true)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.message.toLowerCase()).toContain('could not be loaded')
      expect(r.message.toLowerCase()).not.toContain('sign in')
    }
  })
  it('disables when more than 5 rows somehow exist', () => {
    expect(canSave(many(7), loaded).ok).toBe(false)
  })
})

describe('displayStatus', () => {
  it('ready is plain and usable', () => {
    expect(displayStatus(m('a'))).toMatchObject({ label: 'Saved', canOpen: true })
  })
  it('pending is not openable', () => {
    expect(displayStatus(m('a', { status: 'pending' }))).toMatchObject({ label: 'Uploading', canOpen: false })
  })
  it('failed is not openable and tells the user to delete it', () => {
    const s = displayStatus(m('a', { status: 'failed' }))
    expect(s.canOpen).toBe(false)
    expect(s.label).toBe('Upload failed')
  })
  it('an unknown status is treated as not openable', () => {
    expect(displayStatus(m('a', { status: 'weird' as never })).canOpen).toBe(false)
  })
})

describe('sortModels', () => {
  it('orders newest first without mutating the input', () => {
    const a = m('a', { createdAt: '2026-01-01T00:00:00Z' })
    const b = m('b', { createdAt: '2026-03-01T00:00:00Z' })
    const c = m('c', { createdAt: '2026-02-01T00:00:00Z' })
    const input = [a, b, c]
    expect(sortModels(input).map((x) => x.id)).toEqual(['b', 'c', 'a'])
    expect(input.map((x) => x.id)).toEqual(['a', 'b', 'c'])
  })
  it('is stable for equal times and handles empty', () => {
    expect(sortModels([])).toEqual([])
    expect(sortModels([m('a'), m('b')]).map((x) => x.id)).toEqual(['a', 'b'])
  })
})

describe('openSaved', () => {
  const blob = new Blob([new Uint8Array([1, 2, 3])])

  it('returns a File named with the stored extension that validateUpload accepts', () => {
    const file = openSaved({ name: 'Wing v2', extension: '.stl' }, blob)
    expect(file).toBeInstanceOf(File)
    expect(file.name).toBe('Wing v2.stl')
    expect(file.size).toBe(3)
    const v = validateUpload([file])
    expect(v.ok).toBe(true)
    if (v.ok) expect(v.extension).toBe('.stl')
  })
  it('does not double the extension when the name already has it', () => {
    expect(openSaved({ name: 'part.stl', extension: '.stl' }, blob).name).toBe('part.stl')
    expect(openSaved({ name: 'PART.STL', extension: '.stl' }, blob).name).toBe('PART.STL')
  })
  it('uses the stored extension even when the name ends in another one', () => {
    const file = openSaved({ name: 'bracket.final', extension: '.step' }, blob)
    expect(file.name).toBe('bracket.final.step')
    expect(validateUpload([file])).toMatchObject({ ok: true, extension: '.step' })
    expect(suggestedUnit('.step')).toBe('mm')
  })
  it('a name ending in a different supported extension still gets the stored one', () => {
    expect(openSaved({ name: 'a.obj', extension: '.stl' }, blob).name).toBe('a.obj.stl')
  })
  it('keeps unicode names', () => {
    expect(openSaved({ name: 'Tragfläche ✈', extension: '.glb' }, blob).name).toBe('Tragfläche ✈.glb')
  })
  it('falls back to a safe name when the stored name is empty or only whitespace', () => {
    for (const name of ['', '   ']) {
      const file = openSaved({ name, extension: '.glb' }, blob)
      expect(file.name).toBe('model.glb')
      expect(validateUpload([file]).ok).toBe(true)
    }
  })
  it('strips path separators so the name is a plain file name', () => {
    const file = openSaved({ name: '../../etc/x', extension: '.ply' }, blob)
    expect(file.name).not.toMatch(/[\\/]/)
    expect(file.name.endsWith('.ply')).toBe(true)
  })
})

describe('validateName', () => {
  it('trims and accepts 1 to 200 characters', () => {
    expect(validateName('  Wing  ')).toEqual({ ok: true, name: 'Wing' })
    expect(validateName('a'.repeat(200)).ok).toBe(true)
  })
  it('rejects empty, too long and control characters', () => {
    for (const bad of ['', '   ', 'a'.repeat(201), 'a\nb', 'a‎b']) expect(validateName(bad).ok).toBe(false)
  })
})

describe('defaultName and formatSize', () => {
  it('drops the extension and falls back to Model', () => {
    expect(defaultName('wing.v2.stl')).toBe('wing.v2')
    expect(defaultName('.stl')).toBe('Model')
  })
  it('formats sizes', () => {
    expect(formatSize(10)).toBe('1 KB')
    expect(formatSize(2048)).toBe('2 KB')
    expect(formatSize(5 * 1024 * 1024)).toBe('5.0 MB')
  })
})
