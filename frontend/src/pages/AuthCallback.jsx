import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuthStore } from '../stores/authStore'
import { consumeVerifier } from '../utils/pkce'

const EXPIRED_MESSAGE = 'Sign-in session expired, please try again'
const CANCELLED_MESSAGE = 'Sign-in was cancelled.'
const FAILED_MESSAGE = 'Google sign-in failed. Please try again.'

function AuthCallback() {
  const navigate = useNavigate()
  const location = useLocation()
  const exchangeOAuthCode = useAuthStore((state) => state.exchangeOAuthCode)
  const started = useRef(false)
  const [error, setError] = useState('')

  useEffect(() => {
    // StrictMode runs effects twice in dev; the code must only be exchanged once.
    if (started.current) return
    started.current = true

    // Always consume the verifier first so it can never be reused, whatever the outcome.
    const verifier = consumeVerifier()
    const params = new URLSearchParams(location.search)
    const code = params.get('code')
    const oauthError = params.get('error')

    // Keep the one-time code out of the browser history.
    navigate(location.pathname, { replace: true })

    Promise.resolve()
      .then(() => {
        // error_description comes from the URL and is never displayed.
        if (oauthError) throw new Error(oauthError === 'access_denied' ? CANCELLED_MESSAGE : FAILED_MESSAGE)
        if (!code || !verifier) throw new Error(EXPIRED_MESSAGE)
        return exchangeOAuthCode(code, verifier)
      })
      .then(() => navigate('/app', { replace: true }))
      .catch((err) => setError(err?.message || 'Sign-in failed, please try again'))
  }, [exchangeOAuthCode, navigate, location.pathname, location.search])

  return (
    <div className="relative min-h-screen flex items-center justify-center overflow-hidden p-4 bg-bg">
      <section className="w-full max-w-[540px] rounded-3xl border border-border shadow-lg bg-surface p-8 text-center">
        {error ? (
          <div className="state-panel state-panel-error">
            <h1 className="font-display text-2xl font-bold text-text-primary">Sign-in failed</h1>
            <p role="alert" className="mt-2 text-sm text-error">{error}</p>
            <Link to="/login" className="btn btn-primary mt-6 rounded-xl">Back to sign in</Link>
          </div>
        ) : (
          <div role="status" className="flex flex-col items-center gap-3 text-text-secondary">
            <span className="spinner" aria-hidden="true" />
            <span>Signing you in...</span>
          </div>
        )}
      </section>
    </div>
  )
}

export default AuthCallback
