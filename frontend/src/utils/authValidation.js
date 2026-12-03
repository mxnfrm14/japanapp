export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 72
export const EMAIL_MAX = 254

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/

export function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase()
}

export function validateEmail(email) {
  const value = String(email ?? '')
  if (!value.trim()) return 'Email is required.'
  if (/\s/.test(value.trim())) return 'Email must not contain spaces.'
  const normalized = normalizeEmail(value)
  if (normalized.length > EMAIL_MAX) return `Email must be at most ${EMAIL_MAX} characters.`
  if (!EMAIL_PATTERN.test(normalized)) return 'Enter a valid email address (e.g. you@example.com).'
  return null
}

export function validatePassword(password, { mode = 'signup' } = {}) {
  const value = String(password ?? '')
  if (!value) return 'Password is required.'
  if (mode === 'login') return null
  if (value.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters.`
  if (new TextEncoder().encode(value).length > PASSWORD_MAX) return `Password must be at most ${PASSWORD_MAX} bytes.`
  return null
}

export function validatePasswordConfirm(password, confirm) {
  if (!confirm) return 'Please confirm your password.'
  if (password !== confirm) return 'Passwords do not match.'
  return null
}
