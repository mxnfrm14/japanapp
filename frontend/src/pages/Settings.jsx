import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { isDeleteConfirmationValid, requiresPassword } from '../utils/accountDeletion'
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

const HOLD_TO_CONFIRM_DURATION = 1600

function HoldToConfirmButton({ disabled, pending, onConfirm, children }) {
  const [holding, setHolding] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const timerRef = useRef(null)
  const activePointerIdRef = useRef(null)
  const isHoldingRef = useRef(false)

  const clearTimer = useCallback(() => {
    if (timerRef.current === null) return
    window.clearTimeout(timerRef.current)
    timerRef.current = null
  }, [])

  const cancelHold = useCallback(() => {
    if (!isHoldingRef.current) return
    isHoldingRef.current = false
    activePointerIdRef.current = null
    clearTimer()
    setHolding(false)
  }, [clearTimer])

  const completeHold = useCallback(() => {
    if (!isHoldingRef.current) return
    isHoldingRef.current = false
    activePointerIdRef.current = null
    clearTimer()
    setHolding(false)
    setConfirmed(true)
    onConfirm()
  }, [clearTimer, onConfirm])

  const startHold = useCallback(() => {
    if (disabled || confirmed || isHoldingRef.current) return
    isHoldingRef.current = true
    setHolding(true)
    timerRef.current = window.setTimeout(completeHold, HOLD_TO_CONFIRM_DURATION)
  }, [completeHold, confirmed, disabled])

  useEffect(() => () => clearTimer(), [clearTimer])

  useEffect(() => {
    if (disabled && !pending) cancelHold()
    if (!pending) setConfirmed(false)
  }, [cancelHold, disabled, pending])

  const releasePointerCapture = (event) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const endPointerHold = (event) => {
    if (activePointerIdRef.current !== event.pointerId) return
    cancelHold()
    releasePointerCapture(event)
  }

  const handlePointerDown = (event) => {
    if (!event.isPrimary || event.button !== 0 || disabled) return
    activePointerIdRef.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    startHold()
  }

  const handlePointerMove = (event) => {
    if (!isHoldingRef.current || activePointerIdRef.current !== event.pointerId) return
    const rect = event.currentTarget.getBoundingClientRect()
    const padding = 8
    if (
      event.clientX < rect.left - padding ||
      event.clientX > rect.right + padding ||
      event.clientY < rect.top - padding ||
      event.clientY > rect.bottom + padding
    ) {
      cancelHold()
      releasePointerCapture(event)
    }
  }

  const handleKeyDown = (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    if (!event.repeat) startHold()
  }

  const handleKeyUp = (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    cancelHold()
  }

  const isFilled = holding || confirmed || pending

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={pending ? 'Deleting your account' : 'Hold to permanently delete your account'}
      aria-describedby="hold-delete-help"
      aria-busy={holding || pending}
      onBlur={cancelHold}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onLostPointerCapture={cancelHold}
      onPointerCancel={endPointerHold}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endPointerHold}
      className="btn btn-danger-outline relative isolate w-full touch-none select-none overflow-hidden disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
    >
      <span className="relative">{children}</span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-error text-text-inverse transition-[clip-path] motion-reduce:transition-none"
        style={{
          clipPath: isFilled ? 'inset(0 0 0 0)' : 'inset(0 100% 0 0)',
          transitionDuration: holding ? `${HOLD_TO_CONFIRM_DURATION}ms` : '180ms',
          transitionTimingFunction: holding ? 'linear' : 'cubic-bezier(0.23, 1, 0.32, 1)',
        }}
      >
        {children}
      </span>
    </button>
  )
}

function DeleteAccountSection() {
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)
  const deleteAccount = useAuthStore((state) => state.deleteAccount)
  const dialogRef = useRef(null)
  const triggerRef = useRef(null)
  const formRef = useRef(null)
  const holdConfirmedRef = useRef(false)
  const confirmInputRef = useRef(null)
  const passwordInputRef = useRef(null)
  const submitting = useRef(false)
  const [step, setStep] = useState(0) // 0 closed, 1 warning, 2 confirm
  const [confirmation, setConfirmation] = useState('')
  const [password, setPassword] = useState('')
  const [passwordRequired, setPasswordRequired] = useState(() => requiresPassword(user))
  const [passwordError, setPasswordError] = useState('')
  const [formError, setFormError] = useState('')
  const [pending, setPending] = useState(false)
  const { remaining, start: startCooldown } = useCooldown()
  const titleId = useId()
  const descId = useId()
  const confirmId = useId()
  const passwordId = useId()
  const passwordErrorId = useId()

  const resetState = () => {
    setStep(0)
    setConfirmation('')
    setPassword('')
    setPasswordError('')
    setFormError('')
  }

  // Native modal dialog: focus trap, Escape and inert background come from the browser.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (step > 0 && !dialog.open) dialog.showModal()
    if (step === 0 && dialog.open) dialog.close()
    if (step === 2) confirmInputRef.current?.focus()
  }, [step])

  const close = () => {
    if (submitting.current) return
    resetState()
    triggerRef.current?.focus()
  }

  // Fires for every close, including native ones (Escape, form method=dialog).
  const onClose = () => {
    if (submitting.current) {
      // Closed mid-request: keep the modal usable until the request settles.
      dialogRef.current?.showModal()
      return
    }
    resetState()
    triggerRef.current?.focus()
  }

  const valid = isDeleteConfirmationValid(confirmation) && (!passwordRequired || password.length > 0)

  const showPasswordError = (message, clear) => {
    setPasswordRequired(true)
    setPasswordError(message)
    if (clear) setPassword('')
    setTimeout(() => passwordInputRef.current?.focus(), 0)
  }

  const onSubmit = async (event) => {
    event.preventDefault()
    if (!holdConfirmedRef.current) return
    holdConfirmedRef.current = false
    if (submitting.current || remaining > 0 || !valid) return
    submitting.current = true
    setPending(true)
    setFormError('')
    setPasswordError('')
    try {
      await deleteAccount({ password: passwordRequired ? password : undefined, confirmation })
      resetState()
      navigate('/login', { replace: true })
    } catch (error) {
      if (error?.code === 'invalid_current_password') {
        showPasswordError(error.message || 'Password is incorrect.', true)
      } else if (error?.code === 'password_required') {
        showPasswordError('Enter your password to confirm.', false)
      } else if (error?.code === 'rate_limited') {
        startCooldown(error.retryAfter)
        setFormError('Too many attempts. Please wait before trying again.')
      } else {
        setFormError(error?.message || 'Could not delete your account. Please try again.')
      }
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  return (
    <section className="card border-error">
      <h2 className="font-display text-lg font-bold text-error">Danger zone</h2>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-text-secondary">Permanently delete your account and all of its data.</p>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setStep(1)}
          className="btn btn-danger-outline"
        >
          Delete account
        </button>
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descId}
        onCancel={(event) => { event.preventDefault(); close() }}
        onClose={onClose}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-border bg-surface p-6 text-text-primary shadow-xl backdrop:bg-black/60"
      >
        {step === 1 && (
          <div>
            <h2 id={titleId} className="mb-2 text-2xl font-bold">Delete your account?</h2>
            <p id={descId} className="text-sm text-text-secondary">
              This permanently and irreversibly deletes all of your data: favorites, diary entries, decks you created
              and your progress. This cannot be undone.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" onClick={close} className="btn btn-secondary focus-visible:outline-border-strong">Cancel</button>
              <button type="button" onClick={() => setStep(2)} className="btn btn-danger-outline">Continue</button>
            </div>
          </div>
        )}
        {step === 2 && (
          <form ref={formRef} onSubmit={onSubmit} noValidate>
            <h2 id={titleId} className="mb-2 text-2xl font-bold">Confirm deletion</h2>
            <p id={descId} className="text-sm text-text-secondary">This is your last chance. Your account will be deleted permanently.</p>
            <div className="mt-4 flex flex-col gap-4">
              <div className="flex flex-col">
                <label htmlFor={confirmId} className="mb-2 text-sm font-medium text-text-secondary">Type DELETE to confirm</label>
                <input
                  id={confirmId}
                  ref={confirmInputRef}
                  type="text"
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  className="field"
                />
              </div>
              {passwordRequired && (
                <div className="flex flex-col">
                  <label htmlFor={passwordId} className="mb-2 text-sm font-medium text-text-secondary">Password</label>
                  <input
                    id={passwordId}
                    ref={passwordInputRef}
                    type="password"
                    value={password}
                    onChange={(event) => { setPassword(event.target.value); setPasswordError('') }}
                    autoComplete="current-password"
                    aria-invalid={passwordError ? 'true' : 'false'}
                    aria-describedby={passwordError ? passwordErrorId : undefined}
                    className="field"
                  />
                  {passwordError && <p id={passwordErrorId} role="alert" className="mt-1 text-sm text-error">{passwordError}</p>}
                </div>
              )}
              {formError && <div role="alert" className="rounded-xl border border-error px-4 py-3 text-sm text-error bg-error-subtle">{formError}</div>}
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" onClick={close} disabled={pending} className="btn btn-secondary focus-visible:outline-border-strong">Cancel</button>
              <HoldToConfirmButton
                disabled={!valid || pending || remaining > 0}
                pending={pending}
                onConfirm={() => {
                  holdConfirmedRef.current = true
                  formRef.current?.requestSubmit()
                }}
              >
                {remaining > 0 ? `Try again in ${remaining}s` : pending ? 'Deleting...' : 'Hold to delete permanently'}
              </HoldToConfirmButton>
            </div>
            <p id="hold-delete-help" className="mt-2 text-xs text-text-muted">
              Press and hold for 1.6 seconds to confirm. Release early to cancel.
            </p>
          </form>
        )}
      </dialog>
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

        <DeleteAccountSection />
      </div>
    </div>
  )
}
