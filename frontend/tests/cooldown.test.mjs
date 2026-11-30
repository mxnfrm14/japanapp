import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cooldownSeconds } from '../src/utils/cooldown.js'

test('cooldownSeconds uses retryAfter when valid', () => {
  assert.equal(cooldownSeconds(12), 12)
  assert.equal(cooldownSeconds('7'), 7)
  assert.equal(cooldownSeconds(1.2), 2)
})

test('cooldownSeconds falls back', () => {
  assert.equal(cooldownSeconds(undefined), 60)
  assert.equal(cooldownSeconds(0), 60)
  assert.equal(cooldownSeconds('abc'), 60)
  assert.equal(cooldownSeconds(-5, 10), 10)
})
