export const DELETE_CONFIRMATION = 'DELETE'

// Exact, case-sensitive match (no trimming).
export const isDeleteConfirmationValid = (text) => text === DELETE_CONFIRMATION

// A password is only needed for accounts with an e-mail identity.
// When the provider list is unknown, ask for it (the backend is the judge).
export const requiresPassword = (user) => {
  const providers = user?.app_metadata?.providers
  if (!Array.isArray(providers)) return true
  return providers.includes('email')
}
