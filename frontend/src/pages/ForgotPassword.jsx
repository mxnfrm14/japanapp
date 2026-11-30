import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import useCooldown from '../hooks/useCooldown'
import { useAuthStore } from '../stores/authStore'
import { normalizeEmail, validateEmail } from '../utils/authValidation'

const NEUTRAL_MESSAGE = "If an account exists for this address, you'll receive a reset link shortly."

function ForgotPassword() {
  const requestPasswordReset = useAuthStore((state) => state.requestPasswordReset)
  const [email, setEmail] = useState('')
  const [touched, setTouched] = useState(false)
  const [sent, setSent] = useState(false)
  const [pending, setPending] = useState(false)
  const { remaining, start: startCooldown } = useCooldown()
  const submitting = useRef(false)

  const emailError = validateEmail(email)

  const onSubmit = async (event) => {
    event.preventDefault()
    if (submitting.current || remaining > 0) return
    setTouched(true)
    if (emailError) return

    submitting.current = true
    setPending(true)
    try {
      await requestPasswordReset(normalizeEmail(email))
      setSent(true)
    } catch (err) {
      if (err?.code === 'rate_limited') {
        startCooldown(err.retryAfter)
      } else {
        // Always neutral, so the UI never reveals whether an account exists.
        setSent(true)
      }
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  return (
    <div className="relative min-h-screen flex items-center justify-center overflow-hidden p-4 bg-bg">
      <div className="absolute rounded-full pointer-events-none w-[288px] h-[288px] top-[33%] left-[-96px] bg-secondary opacity-[0.15]" />
      <div className="absolute rounded-full pointer-events-none w-[256px] h-[256px] -top-[56px] right-[-64px] border border-primary opacity-[0.2]" />

      <section className="w-full max-w-[540px] rounded-3xl border border-border shadow-lg bg-surface p-8">
        <h1 className="font-display text-2xl font-bold text-text-primary">Forgot your password?</h1>
        <p className="mt-2 text-sm text-text-secondary">Enter your email and we will send you a link to reset it.</p>

        <form className="mt-7 flex flex-col gap-4" onSubmit={onSubmit} noValidate>
          <div className="flex flex-col">
            <label htmlFor="email" className="mb-2 text-sm font-medium text-text-secondary">Email</label>
            <input id="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} onBlur={() => setTouched(true)} aria-invalid={touched && emailError ? 'true' : 'false'} aria-describedby={touched && emailError ? 'email-error' : undefined} autoComplete="email" placeholder="you@example.com" className="field" />
            {touched && emailError && <p id="email-error" className="mt-1 text-sm text-error">{emailError}</p>}
          </div>

          {remaining > 0 && <div role="alert" className="rounded-xl border border-error px-4 py-3 text-sm text-error bg-error-subtle">Too many attempts. Try again in {remaining}s.</div>}
          {sent && <div role="status" className="rounded-xl border border-success px-4 py-3 text-sm text-success bg-success-subtle">{NEUTRAL_MESSAGE}</div>}

          <div className="pt-2">
            <button type="submit" disabled={pending || remaining > 0} className="btn btn-primary btn-lg w-full rounded-xl shadow-primary">{remaining > 0 ? `Try again in ${remaining}s` : pending ? 'Sending...' : 'Send reset link'}</button>
          </div>

          <div className="pt-4 text-center text-sm text-text-secondary">
            <Link to="/login" className="text-primary-text font-semibold">Back to sign in</Link>
          </div>
        </form>
      </section>
    </div>
  )
}

export default ForgotPassword
