import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanAuthHashFromUrl, hasAuthTokensInHash } from '../src/utils/oauthHash.js'

test('hasAuthTokensInHash detects implicit-flow tokens only', () => {
  assert.equal(hasAuthTokensInHash('#access_token=a&refresh_token=b'), true)
  assert.equal(hasAuthTokensInHash('#type=signup&refresh_token=b'), true)
  assert.equal(hasAuthTokensInHash('#section'), false)
  assert.equal(hasAuthTokensInHash(''), false)
  assert.equal(hasAuthTokensInHash(undefined), false)
})

test('cleanAuthHashFromUrl keeps pathname and search', () => {
  const calls = []
  const hist = { replaceState: (...args) => calls.push(args) }
  const loc = { pathname: '/login', search: '?a=1', hash: '#access_token=x&type=signup' }
  assert.equal(cleanAuthHashFromUrl(loc, hist), true)
  assert.deepEqual(calls, [[null, '', '/login?a=1']])
  assert.equal(cleanAuthHashFromUrl({ ...loc, hash: '#top' }, hist), false)
  assert.equal(calls.length, 1)
})
