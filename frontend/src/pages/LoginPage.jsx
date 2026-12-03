import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Eye, EyeSlash } from '@phosphor-icons/react'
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
  const [searchParams] = useSearchParams()
  const { signInWithEmail, signUpWithEmail, startOAuth, clearError, clearNotice, isLoading, error, user, notice } = useAuthStore()
  // Captured once: the store notice is cleared on unmount (incl. StrictMode's simulated one).
  const [accountDeleted] = useState(notice === 'account_deleted')
  useEffect(() => clearNotice, [clearNotice])
  const [oauthPending, setOauthPending] = useState(false)
  const [oauthError, setOauthError] = useState('')
  const oauthStarted = useRef(false)

  const [mode, setMode] = useState(() => searchParams.get('mode') === 'signup' ? 'signup' : 'signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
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
    setShowPassword(false)
  }

  const onSubmit = async (event) => {
    event.preventDefault()
    setShowPassword(false)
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
        navigate('/app')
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
          <button type="button" onClick={() => navigate('/app')} className="btn btn-primary btn-lg mt-7 w-full rounded-xl shadow-primary">Go to App</button>
        </div>
      </div>
    )
  }

  const eyeLabel = showPassword ? 'Hide password' : 'Show password'
  const pwType = showPassword ? 'text' : 'password'

  return (
    <div className="relative min-h-screen flex items-center justify-center overflow-hidden p-4 bg-bg">
      <div className="absolute rounded-full pointer-events-none w-[288px] h-[288px] top-[33%] left-[-96px] bg-secondary opacity-[0.15]" />
      <div className="absolute rounded-full pointer-events-none w-[256px] h-[256px] -top-[56px] right-[-64px] border border-primary opacity-[0.2]" />

      <section className="relative w-full max-w-md rounded-3xl border border-border shadow-lg bg-surface p-6 sm:p-8">
        <img src="/android-chrome-192x192.png" alt="JapanApp" width="56" height="56" className="mx-auto h-14 w-14 rounded-xl" />
        <h1 className="mt-4 text-center font-display text-2xl font-bold text-text-primary">{isSignup ? 'Create your account' : 'Welcome back'}</h1>
        <p className="mt-2 text-center text-sm text-text-muted">{isSignup ? 'Start learning Japanese today' : 'Log in to pick up where you left off'}</p>

        {accountDeleted && <p role="status" className="mt-4 text-center text-sm text-text-secondary">Your account has been deleted.</p>}

        <form className="mt-7 flex flex-col gap-4" onSubmit={onSubmit} noValidate>
          <div className="flex flex-col">
            <label htmlFor="email" className="mb-2 text-sm font-medium text-text-secondary">Email</label>
            <input id="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} onBlur={() => setTouched((t) => ({ ...t, email: true }))} aria-invalid={shown('email') ? 'true' : 'false'} aria-describedby={shown('email') ? 'email-error' : undefined} autoComplete="email" placeholder="Enter your email" className="field" />
            {shown('email') && <p id="email-error" className="mt-1 text-sm text-error">{shown('email')}</p>}
          </div>

          <div className="flex flex-col">
            <label htmlFor="password" className="mb-2 text-sm font-medium text-text-secondary">Password</label>
            <div className="relative">
              <input id="password" type={pwType} value={password} onChange={(event) => setPassword(event.target.value)} onBlur={() => setTouched((t) => ({ ...t, password: true }))} aria-invalid={shown('password') ? 'true' : 'false'} aria-describedby={shown('password') ? 'password-error' : undefined} autoComplete={isSignup ? 'new-password' : 'current-password'} placeholder={isSignup ? `At least ${PASSWORD_MIN} characters` : 'Enter your password'} className="field pr-12" />
              <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={eyeLabel} aria-pressed={showPassword} aria-controls={isSignup ? "password confirm" : "password"} className="icon-btn absolute right-1 top-1/2 -translate-y-1/2">
                {showPassword ? <EyeSlash size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
              </button>
            </div>
            {shown('password') && <p id="password-error" className="mt-1 text-sm text-error">{shown('password')}</p>}
          </div>

          {isSignup && (
            <div className="flex flex-col">
              <label htmlFor="confirm" className="mb-2 text-sm font-medium text-text-secondary">Confirm password</label>
              <input id="confirm" type={pwType} value={confirm} onChange={(event) => setConfirm(event.target.value)} onBlur={() => setTouched((t) => ({ ...t, confirm: true }))} aria-invalid={shown('confirm') ? 'true' : 'false'} aria-describedby={shown('confirm') ? 'confirm-error' : undefined} autoComplete="new-password" placeholder="Repeat your password" className="field" />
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

          <button type="submit" disabled={isLoading || remaining > 0} className="btn btn-primary btn-lg w-full rounded-xl shadow-primary">{remaining > 0 ? `Try again in ${remaining}s` : isLoading ? 'Loading...' : isSignup ? 'Sign up' : 'Log in'}</button>

          {FEATURES.oauthGoogle && (
            <>
              <div className="flex items-center gap-3 text-xs font-medium tracking-wide text-text-muted" aria-hidden="true">
                <span className="h-px flex-1 bg-border" />
                <span>OR</span>
                <span className="h-px flex-1 bg-border" />
              </div>
              {oauthError && <div role="alert" className="rounded-xl border border-error px-4 py-3 text-sm text-error bg-error-subtle">{oauthError}</div>}
              <button type="button" onClick={onGoogle} disabled={oauthPending || isLoading || oauthRemaining > 0} className="btn btn-secondary btn-lg w-full rounded-xl border-border-strong">
                <img src="/google-g.svg" alt="" width="20" height="20" className="h-5 w-5" />
                {oauthRemaining > 0 ? `Try again in ${oauthRemaining}s` : oauthPending ? 'Redirecting...' : 'Continue with Google'}
              </button>
            </>
          )}

          <div className="pt-2 text-center text-sm text-text-secondary">
            {isSignup ? 'Already have an account?' : "Don't have an account?"}{' '}
            <button type="button" onClick={() => switchMode(isSignup ? 'signin' : 'signup')} className="inline-flex min-h-11 items-center text-primary-text font-semibold underline">{isSignup ? 'Log in' : 'Sign up'}</button>
          </div>
        </form>
      </section>
    </div>
  )
}

export default LoginPage
