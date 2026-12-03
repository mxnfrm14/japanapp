export const DEFAULT_RETRY_AFTER = 60
export const DEFAULT_COOLDOWN_SECONDS = DEFAULT_RETRY_AFTER

export function cooldownSeconds(retryAfter, fallback = DEFAULT_RETRY_AFTER) {
  const value = Number(retryAfter)
  return Number.isFinite(value) && value > 0 ? Math.ceil(value) : fallback
}
