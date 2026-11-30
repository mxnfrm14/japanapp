import { useId, useRef, useState } from 'react'
import PageHeader from '../components/PageHeader'
import useCooldown from '../hooks/useCooldown'
import { useTheme } from '../contexts/useTheme'
import { useAuthStore } from '../stores/authStore'
import { FEATURES } from '../utils/featureFlags'
import {
  PASSWORD_MIN,
  validatePassword,
  validatePasswordConfirm,
} from '../utils/authValidation'

function ChangePasswordSection() {
  const changePassword = useAuthStore((state) => state.changePassword)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [touched, setTouched] = useState({})
  const [serverCurrentError, setServerCurrentError] = useState('')
  const [formError, setFormError] = useState('')
  const [success, setSuccess] = useState('')
  const [pending, setPending] = useState(false)
  const { remaining, start: startCooldown } = useCooldown()
  const submitting = useRef(false)

  const errors = {
    current: validatePassword(current, { mode: 'login' }) || serverCurrentError || null,
    next:
      validatePassword(next, { mode: 'signup' }) ||
      (next && next === current ? 'New password must be different from the current one.' : null),
    confirm: validatePasswordConfirm(next, confirm),
  }
  const shown = (field) => (touched[field] ? errors[field] : null)
  const touch = (field) => setTouched((t) => ({ ...t, [field]: true }))

  const onSubmit = async (event) => {
    event.preventDefault()
    if (submitting.current || remaining > 0) return
    setFormError('')
    setSuccess('')
    setTouched({ current: true, next: true, confirm: true })
    if (errors.current || errors.next || errors.confirm) return

    submitting.current = true
    setPending(true)
    try {
      await changePassword(current, next)
      setCurrent('')
      setNext('')
      setConfirm('')
      setTouched({})
      setServerCurrentError('')
      setSuccess('Password updated')
    } catch (error) {
      if (error?.code === 'invalid_current_password') {
        setServerCurrentError(error.message || 'Current password is incorrect.')
      } else if (error?.code === 'rate_limited') {
        startCooldown(error.retryAfter)
        setFormError('Too many attempts. Please wait before trying again.')
      } else {
        setFormError(error?.message || 'Could not update your password. Please try again.')
      }
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  const fieldProps = (field, id) => ({
    id,
    'aria-invalid': shown(field) ? 'true' : 'false',
    'aria-describedby': shown(field) ? `${id}-error` : undefined,
    onBlur: () => touch(field),
    className: 'field',
  })

  return (
    <section className="card">
      <h2 className="font-display text-lg font-bold text-text-primary">Change password</h2>
      <form className="mt-4 flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        <div className="flex flex-col">
          <label htmlFor="current-password" className="mb-2 text-sm font-medium text-text-secondary">Current password</label>
          <input
            {...fieldProps('current', 'current-password')}
            type="password"
            value={current}
            onChange={(event) => { setCurrent(event.target.value); setServerCurrentError(''); setSuccess('') }}
            autoComplete="current-password"
          />
          {shown('current') && <p id="current-password-error" className="mt-1 text-sm text-error">{shown('current')}</p>}
        </div>

        <div className="flex flex-col">
          <label htmlFor="new-password" className="mb-2 text-sm font-medium text-text-secondary">New password</label>
          <input
            {...fieldProps('next', 'new-password')}
            type="password"
            value={next}
            onChange={(event) => { setNext(event.target.value); setSuccess('') }}
            autoComplete="new-password"
            placeholder={`At least ${PASSWORD_MIN} characters`}
          />
          {shown('next') && <p id="new-password-error" className="mt-1 text-sm text-error">{shown('next')}</p>}
        </div>

        <div className="flex flex-col">
          <label htmlFor="confirm-new-password" className="mb-2 text-sm font-medium text-text-secondary">Confirm new password</label>
          <input
            {...fieldProps('confirm', 'confirm-new-password')}
            type="password"
            value={confirm}
            onChange={(event) => { setConfirm(event.target.value); setSuccess('') }}
            autoComplete="new-password"
          />
          {shown('confirm') && <p id="confirm-new-password-error" className="mt-1 text-sm text-error">{shown('confirm')}</p>}
        </div>

        {formError && <div role="alert" className="rounded-xl border border-error px-4 py-3 text-sm text-error bg-error-subtle">{formError}</div>}
        {success && <div role="status" className="rounded-xl border border-success px-4 py-3 text-sm text-success bg-success-subtle">{success}</div>}

        <div>
          <button type="submit" disabled={pending || remaining > 0} className="btn btn-primary">
            {remaining > 0 ? `Try again in ${remaining}s` : pending ? 'Updating...' : 'Update password'}
          </button>
        </div>
      </form>
    </section>
  )
}

export default function Settings() {
  const { dark, setDark } = useTheme()
  const labelId = useId()

  const { signOut, isLoading } = useAuthStore()

  return (
    <div className="max-w-4xl mx-auto">
      <PageHeader title="Settings" jp="設定" />

      <div className="space-y-4">
        <section className="card flex items-center justify-between gap-4">
          <span id={labelId} className="font-medium text-text-primary">Dark mode</span>
          <button
            type="button"
            role="switch"
            aria-checked={dark}
            aria-labelledby={labelId}
            onClick={() => setDark(!dark)}
            className="inline-flex h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center"
          >
            <span
              aria-hidden="true"
              className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors motion-reduce:transition-none ${dark ? 'border-primary bg-primary' : 'border-border-strong bg-surface-raised'}`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-surface shadow-sm transition-transform motion-reduce:transition-none ${dark ? 'translate-x-6' : 'translate-x-1'}`}
              />
            </span>
          </button>
        </section>

        {FEATURES.passwordReset && <ChangePasswordSection />}

        <section className="card flex items-center justify-between gap-4">
          <span className="font-medium text-text-primary">Logout</span>
          <button
            type="button"
            onClick={signOut}
            disabled={isLoading}
            className="btn btn-secondary"
          >
            {isLoading ? 'Signing out...' : 'Sign out'}
          </button>
        </section>
      </div>
    </div>
  )
}
