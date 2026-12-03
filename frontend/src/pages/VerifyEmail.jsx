import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import useCooldown from '../hooks/useCooldown'
import { useAuthStore } from '../stores/authStore'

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

function VerifyEmail() {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const verifyEmail = useAuthStore((state) => state.verifyEmail)
  // Copy the token once, then drop it from the URL (history, referrers, screenshots).
  const [{ tokenHash, type }] = useState(() => ({
    tokenHash: searchParams.get('token_hash'),
    type: searchParams.get('type'),
  }))
  const hasToken = Boolean(tokenHash) && (!type || type === 'signup' || type === 'email')

  const [pending, setPending] = useState(hasToken)
  const [failure, setFailure] = useState(null)
  const { remaining, start: startCooldown } = useCooldown()
  const started = useRef(false)
  const running = useRef(false)

  useEffect(() => {
    if (location.search) setSearchParams({}, { replace: true })
  }, [location.search, setSearchParams])

  const run = async () => {
    if (running.current) return
    running.current = true
    setFailure(null)
    setPending(true)
    try {
      await verifyEmail(tokenHash)
      navigate('/app', { replace: true })
    } catch (err) {
      if (err?.code === 'rate_limited') {
        startCooldown(err.retryAfter)
        setFailure({ kind: 'rate_limited', message: 'Too many attempts. Please wait before trying again.' })
      } else if (err?.code === 'invalid_or_expired_token') {
        setFailure({ kind: 'expired', message: 'This confirmation link is invalid or has expired.' })
      } else {
        setFailure({ kind: 'other', message: err?.message || 'Email confirmation failed. Please try again.' })
      }
    } finally {
      running.current = false
      setPending(false)
    }
  }

  useEffect(() => {
    // StrictMode runs effects twice: the token is single-use, so only call once.
    if (!hasToken || started.current) return
    started.current = true
    run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!hasToken) {
    return (
      <Shell>
        <h1 className="font-display text-2xl font-bold text-text-primary">Invalid confirmation link</h1>
        <p className="mt-2 text-sm text-text-secondary">This email confirmation link is missing or malformed.</p>
        <div className="mt-6 text-sm">
          <Link to="/login" className="text-primary-text font-semibold">Back to sign in</Link>
        </div>
      </Shell>
    )
  }

  return (
    <Shell>
      <h1 className="font-display text-2xl font-bold text-text-primary">Verify your email</h1>

      {pending && (
        <div role="status" className="mt-6 flex items-center gap-3 text-sm text-text-secondary">
          <span className="spinner" aria-hidden="true" />
          <span>Confirming your email…</span>
        </div>
      )}

      {!pending && failure && (
        <div className="mt-6 flex flex-col gap-4">
          <div role="alert" className="rounded-xl border border-error px-4 py-3 text-sm text-error bg-error-subtle">
            {failure.message}
            {failure.kind === 'expired' && (
              <>{' '}Please <Link to="/login" className="font-semibold underline">sign in to request a new one</Link>.</>
            )}
          </div>

          {failure.kind !== 'expired' && (
            <button type="button" onClick={run} disabled={remaining > 0} className="btn btn-primary btn-lg w-full rounded-xl shadow-primary">
              {remaining > 0 ? `Try again in ${remaining}s` : 'Try again'}
            </button>
          )}

          <div className="pt-2 text-center text-sm text-text-secondary">
            <Link to="/login" className="text-primary-text font-semibold">Back to sign in</Link>
          </div>
        </div>
      )}
    </Shell>
  )
}

export default VerifyEmail
