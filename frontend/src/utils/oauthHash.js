// Supabase's implicit flow (e.g. email confirmation) can leave tokens in the URL fragment.
// The app never uses them; cleanAuthHashFromUrl removes them from the address bar at boot.
export function hasAuthTokensInHash(hash) {
  return /(^#|&)(access_token|refresh_token)=/.test(String(hash ?? ''))
}

export function cleanAuthHashFromUrl(loc = window.location, hist = window.history) {
  if (!hasAuthTokensInHash(loc.hash)) return false
  hist.replaceState(null, '', `${loc.pathname}${loc.search}`)
  return true
}
