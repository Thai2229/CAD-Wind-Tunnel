export type SignUpInput = { name: string; email: string; password: string }
export type SignInInput = { email: string; password: string }
export type FieldErrors = { name?: string; email?: string; password?: string }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@.]+$/
const CONTROL = /\p{Cc}/u
const MAX_EMAIL = 254
const MAX_NAME = 100
const MIN_PASSWORD = 8
const MAX_PASSWORD = 128

function checkName(value: unknown): { value: string; error?: string } {
  let name = ''
  if (typeof value === 'string') name = value.trim()
  if (name === '' || name.length > MAX_NAME || CONTROL.test(name)) {
    return { value: name, error: 'Enter your name (up to 100 characters, no line breaks).' }
  }
  return { value: name }
}

function checkEmail(value: unknown): { value: string; error?: string } {
  let email = ''
  if (typeof value === 'string') email = value.trim().toLowerCase()
  if (!EMAIL.test(email) || email.length > MAX_EMAIL) {
    return { value: email, error: 'Enter a valid email address.' }
  }
  return { value: email }
}

function checkPassword(value: unknown, minLength: number): { value: string; error?: string } {
  let password = ''
  if (typeof value === 'string') password = value
  if (password.length < minLength) {
    if (minLength === 1) return { value: password, error: 'Enter your password.' }
    return { value: password, error: `Password is too short. Use at least ${minLength} characters.` }
  }
  if (password.length > MAX_PASSWORD) {
    return { value: password, error: `Password is too long. Use ${MAX_PASSWORD} characters or fewer.` }
  }
  return { value: password }
}

export function validateSignUp(
  input: SignUpInput,
): { ok: true; value: SignUpInput } | { ok: false; errors: FieldErrors } {
  const name = checkName(input?.name)
  const email = checkEmail(input?.email)
  const password = checkPassword(input?.password, MIN_PASSWORD)
  if (name.error || email.error || password.error) {
    const errors: FieldErrors = {}
    if (name.error) errors.name = name.error
    if (email.error) errors.email = email.error
    if (password.error) errors.password = password.error
    return { ok: false, errors }
  }
  return { ok: true, value: { name: name.value, email: email.value, password: password.value } }
}

// Sign-in has no minimum length: an older or imported password may be short.
export function validateSignIn(
  input: SignInInput,
): { ok: true; value: SignInInput } | { ok: false; errors: FieldErrors } {
  const email = checkEmail(input?.email)
  const password = checkPassword(input?.password, 1)
  if (email.error || password.error) {
    const errors: FieldErrors = {}
    if (email.error) errors.email = email.error
    if (password.error) errors.password = password.error
    return { ok: false, errors }
  }
  return { ok: true, value: { email: email.value, password: password.value } }
}
