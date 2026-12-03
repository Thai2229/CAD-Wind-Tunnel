import { useState } from 'react'
import { TextField } from './TextField'

type Props = {
  id: string
  label: string
  value: string
  autoComplete: 'current-password' | 'new-password'
  error?: string | undefined
  onChange: (v: string) => void
}

// A password input with its own Show password checkbox. The shown state lives here, so it is gone when the form is.
export function PasswordField({ id, label, value, autoComplete, error, onChange }: Props) {
  const [show, setShow] = useState(false)
  let type = 'password'
  if (show) type = 'text'
  return (
    <>
      <TextField id={id} label={label} type={type} value={value} autoComplete={autoComplete} error={error} onChange={onChange} />
      <label className="toggle">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
        <span>Show password</span>
      </label>
    </>
  )
}
