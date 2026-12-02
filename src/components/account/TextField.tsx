import type { HTMLInputTypeAttribute } from 'react'

type Props = {
  id: string
  label: string
  type: HTMLInputTypeAttribute
  value: string
  autoComplete: string
  error?: string | undefined
  inputMode?: 'numeric' | 'email' | 'text'
  maxLength?: number
  className?: string
  onChange: (v: string) => void
}

export function TextField({ id, label, type, value, autoComplete, error, inputMode, maxLength, className, onChange }: Props) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={type}
        className={className}
        value={value}
        autoComplete={autoComplete}
        inputMode={inputMode}
        maxLength={maxLength}
        aria-invalid={error !== undefined}
        aria-describedby={`${id}-error`}
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="field-error" id={`${id}-error`} role="alert">
        {error}
      </p>
    </div>
  )
}
