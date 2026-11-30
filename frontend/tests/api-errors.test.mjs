import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, test } from 'node:test'
import apiClient, { configureAuthHandlers, extractErrorMessage } from '../src/services/api.js'

const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  },
})

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
})

let refreshCalls = 0
beforeEach(() => {
  storage.clear()
  refreshCalls = 0
  configureAuthHandlers({
    onUnauthorized: async () => { refreshCalls++; return false },
    onSessionExpired: () => {},
  })
})
afterEach(() => {
  mock.restoreAll()
  configureAuthHandlers({})
})

const failWith = async (response) => {
  mock.method(globalThis, 'fetch', async () => response)
  return apiClient.get('/x').then(() => assert.fail('should reject'), (error) => error)
}

test('extractErrorMessage handles string, array, object and fallback', () => {
  assert.equal(extractErrorMessage({ detail: 'Nope' }), 'Nope')
  assert.equal(
    extractErrorMessage({ detail: [{ loc: ['body', 'email'], msg: 'bad email', type: 'x' }] }),
    'email: bad email',
  )
  assert.equal(extractErrorMessage({ detail: [{ msg: 'only msg' }] }), 'only msg')
  assert.equal(extractErrorMessage({ detail: { msg: 'obj' } }), 'obj')
  assert.equal(extractErrorMessage({ detail: { foo: 1 } }, 'fb'), 'fb')
  assert.equal(extractErrorMessage(null, 'fb'), 'fb')
  assert.notEqual(extractErrorMessage({ detail: [{}] }), '[object Object]')
})

test('string detail is kept with status, code and data', async () => {
  const body = { detail: 'Bad thing', code: 'some_code' }
  const error = await failWith(json(body, 400))
  assert.equal(error.message, 'Bad thing')
  assert.equal(error.status, 400)
  assert.equal(error.code, 'some_code')
  assert.deepEqual(error.data, body)
})

test('422 array detail becomes a readable message', async () => {
  const error = await failWith(json({ detail: [{ loc: ['body', 'password'], msg: 'too short', type: 'v' }] }, 422))
  assert.equal(error.message, 'password: too short')
  assert.equal(error.status, 422)
})

test('429 uses body retry_after', async () => {
  const error = await failWith(json({ detail: 'Slow down', code: 'rate_limited', retry_after: 12 }, 429, { 'Retry-After': '99' }))
  assert.equal(error.code, 'rate_limited')
  assert.equal(error.retryAfter, 12)
  assert.equal(error.message, 'Slow down')
  assert.equal(error.status, 429)
})

test('429 falls back to the Retry-After header (seconds and date)', async () => {
  let error = await failWith(json({}, 429, { 'Retry-After': '30' }))
  assert.equal(error.code, 'rate_limited')
  assert.equal(error.retryAfter, 30)
  assert.ok(error.message.length > 0)
  error = await failWith(json({}, 429, { 'Retry-After': new Date(Date.now() + 20000).toUTCString() }))
  assert.ok(error.retryAfter >= 18 && error.retryAfter <= 21)
})

test('429 with nothing defaults to 60 seconds', async () => {
  const error = await failWith(new Response('', { status: 429 }))
  assert.equal(error.code, 'rate_limited')
  assert.equal(error.retryAfter, 60)
  assert.ok(error.message.length > 0)
})

test('429 never refreshes or retries', async () => {
  localStorage.setItem('authToken', 'tok')
  let calls = 0
  mock.method(globalThis, 'fetch', async () => { calls++; return json({ detail: 'x' }, 429) })
  await assert.rejects(apiClient.get('/x'))
  assert.equal(calls, 1)
  assert.equal(refreshCalls, 0)
})

test('401 still refreshes and retries once', async () => {
  localStorage.setItem('authToken', 'tok')
  let calls = 0
  configureAuthHandlers({
    onUnauthorized: async () => { refreshCalls++; localStorage.setItem('authToken', 'new'); return true },
  })
  mock.method(globalThis, 'fetch', async (_url, options) => {
    calls++
    return options.headers.Authorization === 'Bearer new' ? json({ ok: true }) : json({ detail: 'expired' }, 401)
  })
  const result = await apiClient.get('/x')
  assert.equal(result.status, 200)
  assert.equal(calls, 2)
  assert.equal(refreshCalls, 1)
})
