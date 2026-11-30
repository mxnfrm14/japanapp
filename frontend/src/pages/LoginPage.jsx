import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '../stores/authStore'

function LoginPage() {
  const navigate = useNavigate()
  const { signInWithEmail, signUpWithEmail, isLoading, error, user } = useAuthStore()

  const [mode, setMode] = useState('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')

  const onSubmit = async (event) => {
    event.preventDefault()
    setMessage('')

    const action = mode === 'signin' ? signInWithEmail : signUpWithEmail
    const result = await action({ email, password })

    if (!result.error) {
      if (mode === 'signin' || result.signedIn) {
        navigate('/')
        return
      }

      setMode('signin')
      setMessage('Account created. Please sign in.')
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
            <button type="button" aria-pressed={mode === 'signin'} onClick={() => { setMode('signin'); setMessage('') }} className={`min-h-11 px-4 py-2 rounded-xl font-medium ${mode === 'signin' ? 'bg-surface text-text-primary shadow-sm' : 'text-text-secondary'}`}>Sign in</button>
            <button type="button" aria-pressed={mode === 'signup'} onClick={() => { setMode('signup'); setMessage('') }} className={`min-h-11 px-4 py-2 rounded-xl font-medium ${mode === 'signup' ? 'bg-surface text-text-primary shadow-sm' : 'text-text-secondary'}`}>Sign up</button>
          </div>

          {/* Heading */}
          <h2 className="font-display text-2xl font-bold mt-6 text-text-primary">{mode === 'signin' ? 'Welcome back' : 'Create your account'}</h2>
          <p className="mt-2 text-sm text-text-secondary">{mode === 'signin' ? 'Sign in to continue where you left off.' : 'Register with email and start exploring JapanApp.'}</p>

          <form className="mt-7 flex flex-col gap-4" onSubmit={onSubmit}>
            <div className="flex flex-col">
              <label htmlFor="email" className="mb-2 text-sm font-medium text-text-secondary">Email</label>
              <input id="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" placeholder="you@example.com" className="field" />
            </div>

            <div className="flex flex-col">
              <label htmlFor="password" className="mb-2 text-sm font-medium text-text-secondary">Password</label>
              <input id="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} placeholder="At least 6 characters" className="field" />
            </div>

            {error && <div role="alert" className="rounded-xl border border-error px-4 py-3 text-sm text-error bg-error-subtle">{error}</div>}
            {message && <div role="status" className="rounded-xl border border-success px-4 py-3 text-sm text-success bg-success-subtle">{message}</div>}

            <div className="pt-2">
              <button type="submit" disabled={isLoading} className="btn btn-primary btn-lg w-full rounded-xl shadow-primary">{isLoading ? 'Loading...' : mode === 'signin' ? 'Sign in' : 'Create account'}</button>
            </div>

            <div className="pt-4 text-center text-sm text-text-secondary">
              {mode === 'signin' ? 'New here?' : 'Already have an account?'}{' '}
              <button type="button" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setMessage('') }} className="text-primary-text font-semibold">{mode === 'signin' ? 'Create one' : 'Sign in'}</button>
            </div>
          </form>
        </section>
      </div>
    </div>
  )
}

export default LoginPage
