import type { LengthUnit } from './aero'

export const MAX_SAVED_MODELS = 5
export const UNITS: LengthUnit[] = ['mm', 'cm', 'm', 'in']

export type SavedModel = {
  id: string
  name: string
  extension: string
  sizeBytes: number
  unit: LengthUnit
  status: 'pending' | 'ready' | 'failed'
  createdAt: string
}

export function slotsLabel(models: SavedModel[]): string {
  return `${models.length} of ${MAX_SAVED_MODELS} saved`
}

// models is null while signed out (or before the list has loaded); loadFailed tells a failed load from signed out
export function canSave(models: SavedModel[] | null, file: File | null, loadFailed = false): { ok: true } | { ok: false; message: string } {
  if (models === null && loadFailed) return { ok: false, message: 'Your saved models could not be loaded.' }
  if (models === null) return { ok: false, message: 'Sign in to save models.' }
  if (file === null) return { ok: false, message: 'Load a model to save it.' }
  if (models.length >= MAX_SAVED_MODELS) {
    return { ok: false, message: `You have ${MAX_SAVED_MODELS} saved models. Delete one to save another.` }
  }
  return { ok: true }
}

export function displayStatus(model: SavedModel): { label: string; canOpen: boolean } {
  if (model.status === 'ready') return { label: 'Saved', canOpen: true }
  if (model.status === 'pending') return { label: 'Uploading', canOpen: false }
  if (model.status === 'failed') return { label: 'Upload failed', canOpen: false }
  return { label: 'Unavailable', canOpen: false }
}

export function sortModels(models: SavedModel[]): SavedModel[] {
  return [...models].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
}

// The stored extension decides how the file is read, so it always ends the name.
export function openSaved(model: { name: string; extension: string }, blob: Blob): File {
  let name = model.name.replace(/[\\/]/g, '_').trim()
  if (name === '') name = 'model'
  if (!name.toLowerCase().endsWith(model.extension)) name += model.extension
  return new File([blob], name)
}

// Same rule as the server: 1 to 200 characters, no control, format or line separator characters.
export function validateName(input: string): { ok: true; name: string } | { ok: false; message: string } {
  const name = input.trim()
  if (name === '' || [...name].length > 200 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name)) {
    return { ok: false, message: 'Use 1 to 200 characters for the name.' }
  }
  return { ok: true, name }
}

// A starting name for a save: the file name without its extension.
export function defaultName(fileName: string): string {
  const name = validateName([...fileName.replace(/\.[^.]*$/, '')].slice(0, 200).join(''))
  if (name.ok) return name.name
  return 'Model'
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
