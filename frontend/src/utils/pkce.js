const VERIFIER_KEY = 'oauth_pkce_verifier'

function base64Url(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

// 32 random bytes -> 43 base64url characters (RFC 7636 allows 43-128).
export function generateCodeVerifier(byteLength = 32) {
  const bytes = new Uint8Array(Math.max(32, Math.min(96, byteLength)))
  globalThis.crypto.getRandomValues(bytes)
  return base64Url(bytes)
}

export async function computeCodeChallenge(verifier) {
  const data = new TextEncoder().encode(verifier)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data)
  return base64Url(new Uint8Array(digest))
}

export function saveVerifier(verifier) {
  sessionStorage.setItem(VERIFIER_KEY, verifier)
}

// Reads and removes the verifier so it can never be reused.
export function consumeVerifier() {
  const verifier = sessionStorage.getItem(VERIFIER_KEY)
  sessionStorage.removeItem(VERIFIER_KEY)
  return verifier
}
