import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import useCooldown from '../hooks/useCooldown'
import { useAuthStore } from '../stores/authStore'
import { PASSWORD_MIN, validatePassword, validatePasswordConfirm } from '../utils/authValidation'

function Shell({ children }) {
  return (
    <div className="relative min-h-screen flex items-center justify-center overflow-hidden p-4 bg-bg">
      <div className="absolute rounded-full pointer-events-none w-[288px] h-[288px] top-[33%] left-[-96px] bg-secondary opacity-[0.15]" />
      <div className="absolute rounded-full pointer-events-none w-[256px] h-[256px] -top-[56px] right-[-64px] border border-primary opacity-[0.2]" />

      <section className="w-full max-w-[540px] rounded-3xl border border-border shadow-lg bg-surface p-8">
        {children}
      </section>
    </div>
  )
}

function ResetPassword() {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const resetPassword = useAuthStore((state) => state.resetPassword)
  // Copy the token once, then drop it from the URL (history, referrers, screenshots).
  const [{ tokenHash, type }] = useState(() => ({
    tokenHash: searchParams.get('token_hash'),
    type: searchParams.get('type'),
  }))
  const hasToken = Boolean(tokenHash) && (!type || type === 'recovery')

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [touched, setTouched] = useState({})
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState(null)
  const { remaining, start: startCooldown } = useCooldown()
  const submitting = useRef(false)

  useEffect(() => {
    if (location.search) setSearchParams({}, { replace: true })
  }, [location.search, setSearchParams])

  const errors = {
    password: validatePassword(password, { mode: 'signup' }),
    confirm: validatePasswordConfirm(password, confirm),
  }
  const shown = (field) => (touched[field] ? errors[field] : null)

  if (!hasToken) {
    return (
      <Shell>
        <h1 className="font-display text-2xl font-bold text-text-primary">Invalid reset link</h1>
        <p className="mt-2 text-sm text-text-secondary">This password reset link is missing or malformed.</p>
        <div className="mt-6 text-sm">
          <Link to="/forgot-password" className="text-primary-text font-semibold">Request a new link</Link>
        </div>
      </Shell>
    )
  }

  const onSubmit = async (event) => {
    event.preventDefault()
    if (submitting.current || remaining > 0) return
    setFailure(null)
    setTouched({ password: true, confirm: true })
    if (errors.password || errors.confirm) return

    submitting.current = true
    setPending(true)
    try {
      await resetPassword(tokenHash, password)
      navigate('/app', { replace: true })
    } catch (err) {
      if (err?.code === 'rate_limited') {
        startCooldown(err.retryAfter)
      } else if (err?.code === 'invalid_or_expired_token') {
        setFailure({ expired: true, message: 'This reset link is invalid or has expired.' })
      } else {
        setFailure({ expired: false, message: err?.message || 'Password reset failed. Please try again.' })
      }
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  return (
    <Shell>
      <h1 className="font-display text-2xl font-bold text-text-primary">Set a new password</h1>
      <p className="mt-2 text-sm text-text-secondary">Choose a new password for your account.</p>

      <form className="mt-7 flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        <div className="flex flex-col">
          <label htmlFor="password" className="mb-2 text-sm font-medium text-text-secondary">New password</label>
          <input id="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} onBlur={() => setTouched((t) => ({ ...t, password: true }))} aria-invalid={shown('password') ? 'true' : 'false'} aria-describedby={shown('password') ? 'password-error' : undefined} autoComplete="new-password" placeholder={`At least ${PASSWORD_MIN} characters`} className="field" />
          {shown('password') && <p id="password-error" className="mt-1 text-sm text-error">{shown('password')}</p>}
        </div>

        <div className="flex flex-col">
          <label htmlFor="confirm" className="mb-2 text-sm font-medium text-text-secondary">Confirm password</label>
          <input id="confirm" type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} onBlur={() => setTouched((t) => ({ ...t, confirm: true }))} aria-invalid={shown('confirm') ? 'true' : 'false'} aria-describedby={shown('confirm') ? 'confirm-error' : undefined} autoComplete="new-password" placeholder="Repeat your password" className="field" />
          {shown('confirm') && <p id="confirm-error" className="mt-1 text-sm text-error">{shown('confirm')}</p>}
        </div>

        {remaining > 0 && <div role="alert" className="rounded-xl border border-error px-4 py-3 text-sm text-error bg-error-subtle">Too many attempts. Try again in {remaining}s.</div>}

        {failure && (
          <div role="alert" className="rounded-xl border border-error px-4 py-3 text-sm text-error bg-error-subtle">
            {failure.message}
            {failure.expired && (
              <>{' '}<Link to="/forgot-password" className="font-semibold underline">Request a new link</Link></>
            )}
          </div>
        )}

        <div className="pt-2">
          <button type="submit" disabled={pending || remaining > 0} className="btn btn-primary btn-lg w-full rounded-xl shadow-primary">{remaining > 0 ? `Try again in ${remaining}s` : pending ? 'Saving...' : 'Reset password'}</button>
        </div>

        <div className="pt-4 text-center text-sm text-text-secondary">
          <Link to="/login" className="text-primary-text font-semibold">Back to sign in</Link>
        </div>
      </form>
    </Shell>
  )
}

export default ResetPassword
