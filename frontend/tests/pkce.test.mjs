import test from 'node:test'
import assert from 'node:assert/strict'
import {
  generateCodeVerifier,
  computeCodeChallenge,
  saveVerifier,
  consumeVerifier,
} from '../src/utils/pkce.js'

test('computeCodeChallenge matches the RFC 7636 vector', async () => {
  const challenge = await computeCodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')
  assert.equal(challenge, 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
})

test('generateCodeVerifier has valid length and charset', () => {
  const seen = new Set()
  for (let i = 0; i < 20; i += 1) {
    const verifier = generateCodeVerifier()
    assert.ok(verifier.length >= 43 && verifier.length <= 128)
    assert.match(verifier, /^[A-Za-z0-9\-._~]+$/)
    seen.add(verifier)
  }
  assert.equal(seen.size, 20)
})

test('saveVerifier/consumeVerifier read once then clear', () => {
  const store = new Map()
  globalThis.sessionStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  }
  saveVerifier('abc')
  assert.equal(consumeVerifier(), 'abc')
  assert.equal(consumeVerifier(), null)
  delete globalThis.sessionStorage
})
