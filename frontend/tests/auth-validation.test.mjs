import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  normalizeEmail,
  validateEmail,
  validatePassword,
  validatePasswordConfirm,
} from '../src/utils/authValidation.js'

test('constants', () => {
  assert.equal(PASSWORD_MIN, 8)
  assert.equal(PASSWORD_MAX, 72)
})

test('normalizeEmail trims and lowercases', () => {
  assert.equal(normalizeEmail('  Foo@Example.COM '), 'foo@example.com')
  assert.equal(normalizeEmail(undefined), '')
})

test('validateEmail accepts valid addresses', () => {
  for (const e of ['a@b.co', 'User.Name+tag@sub.example.com', '  Foo@Example.COM  ']) {
    assert.equal(validateEmail(e), null, e)
  }
})

test('validateEmail rejects invalid addresses', () => {
  for (const e of ['', '   ', 'a@b', 'a@b.c', 'a@.com', '@b.com', 'a b@c.com', 'a@b .com', 'a@@b.com', 'a@b..com', 'plain']) {
    assert.equal(typeof validateEmail(e), 'string', e)
  }
})

test('validateEmail enforces 254 characters', () => {
  const ok = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.com`
  assert.ok(ok.length <= 254)
  assert.equal(validateEmail(ok), null)
  const long = `${'a'.repeat(64)}@${'b'.repeat(190)}.com`
  assert.ok(long.length > 254)
  assert.equal(typeof validateEmail(long), 'string')
})

test('validatePassword signup bounds 7/8/72/73', () => {
  assert.equal(typeof validatePassword('a'.repeat(7)), 'string')
  assert.equal(validatePassword('a'.repeat(8)), null)
  assert.equal(validatePassword('a'.repeat(72), { mode: 'signup' }), null)
  assert.equal(typeof validatePassword('a'.repeat(73), { mode: 'signup' }), 'string')
  assert.equal(typeof validatePassword(''), 'string')
})

test('validatePassword login only requires non-empty', () => {
  assert.equal(validatePassword('123456', { mode: 'login' }), null)
  assert.equal(validatePassword('a'.repeat(100), { mode: 'login' }), null)
  assert.equal(typeof validatePassword('', { mode: 'login' }), 'string')
})

test('validatePasswordConfirm', () => {
  assert.equal(validatePasswordConfirm('abcdefgh', 'abcdefgh'), null)
  assert.equal(typeof validatePasswordConfirm('abcdefgh', 'abcdefgH'), 'string')
  assert.equal(typeof validatePasswordConfirm('abcdefgh', ''), 'string')
})

test('validatePassword measures the max length in UTF-8 bytes', () => {
  assert.equal(validatePassword('a'.repeat(72)), null)
  assert.match(validatePassword('a'.repeat(73)), /72 bytes/)
  // 24 kana = 72 bytes (ok); 25 kana = 75 bytes (too long) although only 25 characters.
  assert.equal(validatePassword('あ'.repeat(24)), null)
  assert.match(validatePassword('あ'.repeat(25)), /72 bytes/)
  // 4-byte emoji: 18 = 72 bytes, 19 = 76 bytes.
  assert.equal(validatePassword('\u{1F600}'.repeat(18)), null)
  assert.match(validatePassword('\u{1F600}'.repeat(19)), /72 bytes/)
})
