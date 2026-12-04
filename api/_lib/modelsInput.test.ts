import { describe, expect, it } from 'vitest'
import { buildStorageKey, isModelId, MAX_BYTES, MAX_CAD_BYTES, parseCreateBody, parsePatchBody } from './modelsInput'

const good = { name: 'Wing', extension: '.stl', sizeBytes: 1000, unit: 'mm' }
const ID = '3f2b8c1e-9d4a-4e6f-8a1b-2c3d4e5f6a7b'

function invalid(body: unknown) {
  const r = parseCreateBody(body)
  expect(r.ok).toBe(false)
  if (!r.ok) {
    expect(typeof r.error).toBe('string')
    expect(r.error.length).toBeGreaterThan(0)
  }
}

describe('limits', () => {
  it('are 50 MB and 20 MB', () => {
    expect(MAX_BYTES).toBe(52428800)
    expect(MAX_CAD_BYTES).toBe(20971520)
  })
})

describe('parseCreateBody', () => {
  it('accepts a valid body and returns exactly the four fields', () => {
    expect(parseCreateBody(good)).toEqual({ ok: true, value: good })
  })

  it('trims the name', () => {
    const r = parseCreateBody({ ...good, name: '  Wing  ' })
    expect(r.ok && r.value.name).toBe('Wing')
  })

  it.each([null, undefined, 'x', 5, [], [good], true])('rejects a non-object body %j', (b) => invalid(b))

  it('rejects unknown fields, including userId, storageKey and status', () => {
    invalid({ ...good, userId: 'someone-else' })
    invalid({ ...good, storageKey: 'users/x/y.stl' })
    invalid({ ...good, status: 'ready' })
  })

  it.each(['name', 'extension', 'sizeBytes', 'unit'])('rejects a missing %s', (field) => {
    const body: Record<string, unknown> = { ...good }
    delete body[field]
    invalid(body)
  })

  describe('name', () => {
    it('accepts 1 and 200 characters, rejects 0, blank and 201', () => {
      expect(parseCreateBody({ ...good, name: 'a' }).ok).toBe(true)
      expect(parseCreateBody({ ...good, name: 'a'.repeat(200) }).ok).toBe(true)
      invalid({ ...good, name: '' })
      invalid({ ...good, name: '   ' })
      invalid({ ...good, name: 'a'.repeat(201) })
    })
    it('counts characters, not UTF-16 units, so 200 emoji are fine', () => {
      expect(parseCreateBody({ ...good, name: '🚗'.repeat(200) }).ok).toBe(true)
    })
    it('keeps unicode, emoji and SQL characters as plain text', () => {
      for (const name of ['Flügel 翼', "x'; drop table models;--", '<img src=x onerror=1>']) {
        const r = parseCreateBody({ ...good, name })
        expect(r.ok && r.value.name).toBe(name)
      }
    })
    it.each(['a\u0000b', 'a\nb', 'a\tb', 'a\u007fb', 'a\u0085b', 'a‮b', 'a​b'])('rejects control or direction characters in %j', (name) => {
      invalid({ ...good, name })
    })
    it.each([1, null, {}, ['a']])('rejects a non-string name %j', (name) => invalid({ ...good, name }))
  })

  describe('extension', () => {
    it.each(['.stl', '.obj', '.glb', '.ply', '.step', '.stp', '.iges', '.igs'])('allows %s', (extension) => {
      expect(parseCreateBody({ ...good, extension }).ok).toBe(true)
    })
    it.each(['.exe', 'stl', '.STL', '.stl ', '.stl/../x', '../.stl', '', '.', '.svg', '.html', null, 3])('rejects %j', (extension) => {
      invalid({ ...good, extension })
    })
  })

  describe('sizeBytes', () => {
    it('accepts 1 and the 50 MB cap for mesh formats, rejects 0 and one over', () => {
      expect(parseCreateBody({ ...good, sizeBytes: 1 }).ok).toBe(true)
      expect(parseCreateBody({ ...good, sizeBytes: MAX_BYTES }).ok).toBe(true)
      invalid({ ...good, sizeBytes: 0 })
      invalid({ ...good, sizeBytes: MAX_BYTES + 1 })
    })
    it.each(['.step', '.stp', '.iges', '.igs'])('caps %s at 20 MB', (extension) => {
      expect(parseCreateBody({ ...good, extension, sizeBytes: MAX_CAD_BYTES }).ok).toBe(true)
      invalid({ ...good, extension, sizeBytes: MAX_CAD_BYTES + 1 })
    })
    it.each([-1, 1.5, NaN, Infinity, '100', null, 1e21, Number.MAX_SAFE_INTEGER + 2])('rejects %j', (sizeBytes) => {
      invalid({ ...good, sizeBytes })
    })
  })

  describe('unit', () => {
    it.each(['mm', 'cm', 'm', 'in'])('allows %s', (unit) => {
      expect(parseCreateBody({ ...good, unit }).ok).toBe(true)
    })
    it.each(['ft', 'MM', '', null, 1, 'mm '])('rejects %j', (unit) => invalid({ ...good, unit }))
  })

  it('does not echo the rejected value in the error', () => {
    const r = parseCreateBody({ ...good, extension: '.SECRET-VALUE' })
    expect(JSON.stringify(r)).not.toContain('SECRET-VALUE')
  })
})

describe('parsePatchBody', () => {
  it('accepts name only, unit only, or both', () => {
    expect(parsePatchBody({ name: 'New' })).toEqual({ ok: true, value: { name: 'New' } })
    expect(parsePatchBody({ unit: 'in' })).toEqual({ ok: true, value: { unit: 'in' } })
    expect(parsePatchBody({ name: 'New', unit: 'cm' })).toEqual({ ok: true, value: { name: 'New', unit: 'cm' } })
  })
  it('rejects an empty patch and non-objects', () => {
    for (const b of [{}, null, undefined, 'x', [], [{ name: 'a' }]]) {
      expect(parsePatchBody(b).ok).toBe(false)
    }
  })
  it.each(['extension', 'sizeBytes', 'status', 'userId', 'user_id', 'storageKey', 'id', 'createdAt', 'uploadedAt'])('rejects %s, even next to a valid name', (field) => {
    expect(parsePatchBody({ name: 'ok', [field]: 'x' }).ok).toBe(false)
    expect(parsePatchBody({ [field]: 'x' }).ok).toBe(false)
  })
  it('applies the same name and unit rules as create', () => {
    for (const body of [{ name: '' }, { name: 'a'.repeat(201) }, { name: 'a\u0000' }, { unit: 'ft' }, { name: undefined }, { unit: null }]) {
      expect(parsePatchBody(body).ok).toBe(false)
    }
  })
})

describe('isModelId', () => {
  it('accepts a UUID in any case', () => {
    expect(isModelId(ID)).toBe(true)
    expect(isModelId(ID.toUpperCase())).toBe(true)
  })
  it.each(['', 'abc', ID + 'x', ' ' + ID, ID.replace(/-/g, ''), "1' or '1'='1", '../' + ID, ID + '/complete', undefined, null, 5])('rejects %j', (v) => {
    expect(isModelId(v)).toBe(false)
  })
})

describe('buildStorageKey', () => {
  it('is users/<userId>/<modelId><ext>', () => {
    expect(buildStorageKey('user-1', ID, '.stl')).toBe(`users/user-1/${ID}.stl`)
  })
  it('refuses a user id or extension that could change the path', () => {
    expect(() => buildStorageKey('a/../b', ID, '.stl')).toThrow()
    expect(() => buildStorageKey('', ID, '.stl')).toThrow()
    expect(() => buildStorageKey('user-1', ID, '.exe')).toThrow()
    expect(() => buildStorageKey('user-1', 'not-a-uuid', '.stl')).toThrow()
  })
})
