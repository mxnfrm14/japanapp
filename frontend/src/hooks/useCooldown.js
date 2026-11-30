import { useCallback, useEffect, useState } from 'react'
import { cooldownSeconds } from '../utils/cooldown'

// Returns the remaining seconds and a `start(retryAfter)` trigger.
export default function useCooldown() {
  const [cooldownEnd, setCooldownEnd] = useState(0)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!cooldownEnd) return undefined
    const timer = setInterval(() => {
      const current = Date.now()
      setNow(current)
      if (current >= cooldownEnd) {
        setCooldownEnd(0)
        clearInterval(timer)
      }
    }, 500)
    return () => clearInterval(timer)
  }, [cooldownEnd])

  const start = useCallback((retryAfter) => {
    const current = Date.now()
    setNow(current)
    setCooldownEnd(current + cooldownSeconds(retryAfter) * 1000)
  }, [])

  const remaining = Math.max(0, Math.ceil((cooldownEnd - now) / 1000))
  return { remaining, start }
}
