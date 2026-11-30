import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import useCooldown from '../hooks/useCooldown'
import { FEATURES } from '../utils/featureFlags'
import { useAuthStore } from '../stores/authStore'
import { computeCodeChallenge, generateCodeVerifier, saveVerifier } from '../utils/pkce'
import {
  PASSWORD_MIN,
  normalizeEmail,
  validateEmail,
  validatePassword,
  validatePasswordConfirm,
} from '../utils/authValidation'

function LoginPage() {
  const navigate = useNavigate()
  const { signInWithEmail, signUpWithEmail, startOAuth, clearError, isLoading, error, user } = useAuthStore()
  const [oauthPending, setOauthPending] = useState(false)
  const [oauthError, setOauthError] = useState('')
  const oauthStarted = useRef(false)

  const [mode, setMode] = useState('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [touched, setTouched] = useState({})
  const [message, setMessage] = useState('')
  // One cooldown per action: a rate limit on one must not block the others.
  const signinCooldown = useCooldown()
  const signupCooldown = useCooldown()
  const oauthCooldown = useCooldown()
  const submitting = useRef(false)

  const isSignup = mode === 'signup'
  const { remaining, start: startCooldown } = isSignup ? signupCooldown : signinCooldown
  const { remaining: oauthRemaining, start: startOauthCooldown } = oauthCooldown

  // Reset the Google button when the page is restored from the back/forward cache.
  useEffect(() => {
    const onPageShow = (event) => {
      if (!event.persisted) return
      oauthStarted.current = false
      setOauthPending(false)
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  // Clear the (rate-limit) store error once the active cooldown is over.
  const wasCoolingDown = useRef(false)
  useEffect(() => {
    if (remaining > 0) {
      wasCoolingDown.current = true
    } else if (wasCoolingDown.current) {
      wasCoolingDown.current = false
      clearError()
    }
  }, [remaining, clearError])
  const errors = {
    email: validateEmail(email),
    password: validatePassword(password, { mode: isSignup ? 'signup' : 'login' }),
    confirm: isSignup ? validatePasswordConfirm(password, confirm) : null,
  }
  const shown = (field) => (touched[field] ? errors[field] : null)

  const switchMode = (next) => {
    setMode(next)
    clearError()
    setMessage('')
    setTouched({})
    setConfirm('')
  }

  const onSubmit = async (event) => {
    event.preventDefault()
    if (submitting.current || isLoading || remaining > 0) return
    setMessage('')
    setTouched({ email: true, password: true, confirm: true })
    if (errors.email || errors.password || errors.confirm) return

    submitting.current = true
    try {
      const action = isSignup ? signUpWithEmail : signInWithEmail
      const result = await action({ email: normalizeEmail(email), password })

      if (result.error) {
        if (result.error.code === 'rate_limited') {
          startCooldown(result.error.retryAfter)
        }
        return
      }

      if (!isSignup || result.signedIn) {
        navigate('/')
        return
      }

      switchMode('signin')
      setMessage(result.confirmationRequired
        ? 'Check your inbox to confirm your email address, then sign in.'
        : 'Account created. Please sign in.')
    } finally {
      submitting.current = false
    }
  }

  const onGoogle = async () => {
    if (oauthStarted.current || oauthRemaining > 0) return
    oauthStarted.current = true
    setOauthPending(true)
    setOauthError('')
    try {
      const verifier = generateCodeVerifier()
      saveVerifier(verifier)
      const challenge = await computeCodeChallenge(verifier)
      const url = await startOAuth('google', challenge, `${window.location.origin}/auth/callback`)
      window.location.assign(url)
    } catch (err) {
      if (err?.code === 'rate_limited') startOauthCooldown(err.retryAfter)
      setOauthError(err?.message || 'Could not start Google sign-in')
      oauthStarted.current = false
      setOauthPending(false)
    }
  }

  if (user) {
    return (
      <div className="relative min-h-screen flex items-center justify-center overflow-hidden p-4 bg-bg">
        <div className="absolute rounded-full pointer-events-none w-[288px] h-[288px] top-[33%] left-[-96px] bg-secondary opacity-[0.15]" />
        <div className="absolute rounded-full pointer-events-none w-[256px] h-[256px] -top-[56px] right-[-64px] border border-primary opacity-[0.2]" />

        <div className="max-w-md w-full bg-surface rounded-2xl border border-border shadow-lg p-6">
          <h1 className="text-3xl font-bold text-text-primary">You are already signed in</h1>
          <p className="mt-3 text-sm text-text-secondary">Your session is active. Continue to your dashboard to manage your profile and explore the app.</p>
          <button type="button" onClick={() => navigate('/')} className="btn btn-primary btn-lg mt-7 w-full rounded-xl shadow-primary">Go to App</button>
        </div>
      </div>
    )
  }

  return (
    <div className="relative min-h-screen flex items-center justify-center overflow-hidden p-4 bg-bg">
      <div className="absolute rounded-full pointer-events-none w-[288px] h-[288px] top-[33%] left-[-96px] bg-secondary opacity-[0.15]" />
      <div className="absolute rounded-full pointer-events-none w-[256px] h-[256px] -top-[56px] right-[-64px] border border-primary opacity-[0.2]" />

      <div className="w-full max-w-[980px] mx-auto flex justify-center">
        <section className="w-full max-w-[540px] rounded-3xl border border-border shadow-lg bg-surface p-8">
          {/* Mode Toggle */}
          <div role="group" aria-label="Sign in or sign up" className="inline-flex rounded-xl bg-surface-raised p-1">
            <button type="button" aria-pressed={mode === 'signin'} onClick={() => switchMode('signin')} className={`min-h-11 px-4 py-2 rounded-xl font-medium ${mode === 'signin' ? 'bg-surface text-text-primary shadow-sm' : 'text-text-secondary'}`}>Sign in</button>
            <button type="button" aria-pressed={mode === 'signup'} onClick={() => switchMode('signup')} className={`min-h-11 px-4 py-2 rounded-xl font-medium ${mode === 'signup' ? 'bg-surface text-text-primary shadow-sm' : 'text-text-secondary'}`}>Sign up</button>
          </div>

          {/* Heading */}
          <h2 className="font-display text-2xl font-bold mt-6 text-text-primary">{mode === 'signin' ? 'Welcome back' : 'Create your account'}</h2>
          <p className="mt-2 text-sm text-text-secondary">{mode === 'signin' ? 'Sign in to continue where you left off.' : 'Register with email and start exploring JapanApp.'}</p>

          <form className="mt-7 flex flex-col gap-4" onSubmit={onSubmit} noValidate>
            <div className="flex flex-col">
              <label htmlFor="email" className="mb-2 text-sm font-medium text-text-secondary">Email</label>
              <input id="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} onBlur={() => setTouched((t) => ({ ...t, email: true }))} aria-invalid={shown('email') ? 'true' : 'false'} aria-describedby={shown('email') ? 'email-error' : undefined} autoComplete="email" placeholder="you@example.com" className="field" />
              {shown('email') && <p id="email-error" className="mt-1 text-sm text-error">{shown('email')}</p>}
            </div>

            <div className="flex flex-col">
              <label htmlFor="password" className="mb-2 text-sm font-medium text-text-secondary">Password</label>
              <input id="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} onBlur={() => setTouched((t) => ({ ...t, password: true }))} aria-invalid={shown('password') ? 'true' : 'false'} aria-describedby={shown('password') ? 'password-error' : undefined} autoComplete={isSignup ? 'new-password' : 'current-password'} placeholder={isSignup ? `At least ${PASSWORD_MIN} characters` : 'Your password'} className="field" />
              {shown('password') && <p id="password-error" className="mt-1 text-sm text-error">{shown('password')}</p>}
            </div>

            {isSignup && (
              <div className="flex flex-col">
                <label htmlFor="confirm" className="mb-2 text-sm font-medium text-text-secondary">Confirm password</label>
                <input id="confirm" type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} onBlur={() => setTouched((t) => ({ ...t, confirm: true }))} aria-invalid={shown('confirm') ? 'true' : 'false'} aria-describedby={shown('confirm') ? 'confirm-error' : undefined} autoComplete="new-password" placeholder="Repeat your password" className="field" />
                {shown('confirm') && <p id="confirm-error" className="mt-1 text-sm text-error">{shown('confirm')}</p>}
              </div>
            )}

            {!isSignup && FEATURES.passwordReset && (
              <div className="-mt-2 text-right text-sm">
                <Link to="/forgot-password" className="text-primary-text font-semibold">Forgot password?</Link>
              </div>
            )}

            {error && <div role="alert" className="rounded-xl border border-error px-4 py-3 text-sm text-error bg-error-subtle">{error}</div>}
            {message && <div role="status" className="rounded-xl border border-success px-4 py-3 text-sm text-success bg-success-subtle">{message}</div>}

            <div className="pt-2">
              <button type="submit" disabled={isLoading || remaining > 0} className="btn btn-primary btn-lg w-full rounded-xl shadow-primary">{remaining > 0 ? `Try again in ${remaining}s` : isLoading ? 'Loading...' : isSignup ? 'Create account' : 'Sign in'}</button>
            </div>

            {FEATURES.oauthGoogle && (
              <>
                <div className="flex items-center gap-3 text-sm text-text-muted" aria-hidden="true">
                  <span className="h-px flex-1 bg-border" />
                  <span>or</span>
                  <span className="h-px flex-1 bg-border" />
                </div>
                {oauthError && <div role="alert" className="rounded-xl border border-error px-4 py-3 text-sm text-error bg-error-subtle">{oauthError}</div>}
                <button type="button" onClick={onGoogle} disabled={oauthPending || isLoading || oauthRemaining > 0} className="btn btn-secondary btn-lg w-full rounded-xl">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
                    <path d="M12 10.2v3.9h5.5c-.2 1.4-1.7 4.1-5.5 4.1-3.3 0-6-2.7-6-6.2s2.7-6.2 6-6.2c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.3 14.5 2.3 12 2.3 6.9 2.3 2.8 6.4 2.8 11.5S6.9 20.7 12 20.7c5.3 0 8.8-3.7 8.8-9 0-.6-.1-1.1-.2-1.5H12z" />
                  </svg>
                  {oauthRemaining > 0 ? `Try again in ${oauthRemaining}s` : oauthPending ? 'Redirecting...' : 'Continue with Google'}
                </button>
              </>
            )}

            <div className="pt-4 text-center text-sm text-text-secondary">
              {isSignup ? 'Already have an account?' : 'New here?'}{' '}
              <button type="button" onClick={() => switchMode(isSignup ? 'signin' : 'signup')} className="text-primary-text font-semibold">{isSignup ? 'Sign in' : 'Create one'}</button>
            </div>
          </form>
        </section>
      </div>
    </div>
  )
}

export default LoginPage
