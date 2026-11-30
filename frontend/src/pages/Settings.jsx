import { useId } from 'react'
import PageHeader from '../components/PageHeader'
import { useTheme } from '../contexts/useTheme'
import { useAuthStore } from '../stores/authStore'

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
