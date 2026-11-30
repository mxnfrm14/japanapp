import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseRetryAfter } from '../src/services/api.js'
import { validateEmail } from '../src/utils/authValidation.js'
import { consumeVerifier, saveVerifier } from '../src/utils/pkce.js'

test('parseRetryAfter: body wins, ceil, header seconds', () => {
  assert.equal(parseRetryAfter(12, '99'), 12)
  assert.equal(parseRetryAfter(1.2), 2)
  assert.equal(parseRetryAfter(undefined, '30'), 30)
  assert.equal(parseRetryAfter('7'), 7)
})

test('parseRetryAfter: invalid values fall back to 60', () => {
  assert.equal(parseRetryAfter(-5, null), 60)
  assert.equal(parseRetryAfter(NaN, ''), 60)
  assert.equal(parseRetryAfter(null, 'garbage'), 60)
  assert.equal(parseRetryAfter('', undefined), 60)
  assert.equal(parseRetryAfter(Infinity, null), 60)
})

test('parseRetryAfter: HTTP date in the past clamps to 1, future is positive', () => {
  assert.equal(parseRetryAfter(null, new Date(Date.now() - 60000).toUTCString()), 1)
  const future = parseRetryAfter(null, new Date(Date.now() + 30000).toUTCString())
  assert.ok(future >= 29 && future <= 31)
})

test('parseRetryAfter: zero is bounded to 1', () => {
  assert.equal(parseRetryAfter(0), 1)
  assert.equal(parseRetryAfter(null, '0'), 1)
})

test('validateEmail edge cases', () => {
  assert.notEqual(validateEmail('a@b'), null)
  assert.notEqual(validateEmail(''), null)
  assert.notEqual(validateEmail(null), null)
  assert.notEqual(validateEmail('a b@c.com'), null)
  assert.equal(validateEmail('  User@Example.COM '), null)
})

test('consumeVerifier removes the stored value and returns null when empty', () => {
  const store = new Map()
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  })
  assert.equal(consumeVerifier(), null)
  saveVerifier('abc')
  assert.equal(consumeVerifier(), 'abc')
  assert.equal(store.size, 0)
  assert.equal(consumeVerifier(), null)
})

test('App.jsx declares reset/oauth routes only behind feature flags (static)', () => {
  const src = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
  assert.match(src, /FEATURES\.passwordReset && <Route path="\/forgot-password"/)
  assert.match(src, /FEATURES\.passwordReset && <Route path="\/reset-password"/)
  assert.match(src, /FEATURES\.oauthGoogle && <Route path="\/auth\/callback"/)
  assert.match(src, /FEATURES\.emailVerification && <Route path="\/verify-email"/)
  const unguarded = src.split('\n').filter((l) => /path="\/(forgot-password|reset-password|verify-email|auth\/callback)"/.test(l) && !/FEATURES\./.test(l))
  assert.deepEqual(unguarded, [])
})
