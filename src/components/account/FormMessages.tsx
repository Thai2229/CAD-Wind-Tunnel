import { useEffect, useRef } from 'react'

// An error line. When it appears it takes keyboard focus (and is announced as an alert), unless the form
// moves focus to the offending field itself (focus={false}).
export function FormError({ message, focus = true }: { message: string | null; focus?: boolean }) {
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (message && focus) ref.current?.focus()
  }, [message, focus])
  if (!message) return null
  return (
    <p className="form-error" role="alert" tabIndex={-1} ref={ref}>
      {message}
    </p>
  )
}

export function Notice({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p className="notice" role="status">
      {message}
    </p>
  )
}
