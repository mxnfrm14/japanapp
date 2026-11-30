import assert from 'node:assert/strict'
import { beforeEach, afterEach, test } from 'node:test'
import { useAuthStore } from '../src/stores/authStore.js'
import { saveSession } from '../src/services/session.js'
import { isDeleteConfirmationValid, requiresPassword } from '../src/utils/accountDeletion.js'

const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  },
})

const auth = () => useAuthStore.getState()
const token = `h.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }))}.s`
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
})
const realFetch = globalThis.fetch
let calls

const seed = () => {
  const session = saveSession({ access_token: token, refresh_token: 'r' })
  useAuthStore.setState({ user: { id: 'u' }, session })
}

beforeEach(() => { storage.clear(); calls = []; seed() })
afterEach(() => { globalThis.fetch = realFetch; auth().clearAuth() })

test('deleteAccount sends DELETE /auth/account with body and Bearer, then clears auth', async () => {
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return json({ success: true }) }
  const result = await auth().deleteAccount({ password: 'pw', confirmation: 'DELETE' })
  assert.deepEqual(result, { success: true })
  assert.equal(calls.length, 1)
  assert.ok(calls[0].url.endsWith('/auth/account'))
  assert.equal(calls[0].init.method, 'DELETE')
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${token}`)
  assert.deepEqual(JSON.parse(calls[0].init.body), { confirmation: 'DELETE', password: 'pw' })
  assert.equal(localStorage.getItem('authToken'), null)
  assert.equal(localStorage.getItem('authRefreshToken'), null)
  assert.equal(auth().session, null)
  assert.equal(auth().user, null)
})

test('deleteAccount omits password when not provided', async () => {
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return json({ success: true }) }
  await auth().deleteAccount({ confirmation: 'DELETE' })
  assert.deepEqual(JSON.parse(calls[0].init.body), { confirmation: 'DELETE' })
})

test('invalid_current_password is thrown without clearing auth', async () => {
  globalThis.fetch = async () => json({ code: 'invalid_current_password', detail: 'Wrong password' }, 400)
  await assert.rejects(auth().deleteAccount({ password: 'x', confirmation: 'DELETE' }), (e) => {
    assert.equal(e.code, 'invalid_current_password')
    assert.equal(e.status, 400)
    return true
  })
  assert.equal(localStorage.getItem('authToken'), token)
  assert.ok(auth().session)
  assert.ok(auth().user)
})

test('success sets the account_deleted notice, which survives clearAuth', async () => {
  globalThis.fetch = async () => json({ success: true })
  await auth().deleteAccount({ password: 'pw', confirmation: 'DELETE' })
  assert.equal(auth().notice, 'account_deleted')
  auth().clearAuth()
  assert.equal(auth().notice, 'account_deleted')
  auth().clearNotice()
  assert.equal(auth().notice, null)
})

test('rate_limited carries retryAfter and keeps the session', async () => {
  globalThis.fetch = async () => json({ detail: 'slow down', retry_after: 17 }, 429)
  await assert.rejects(auth().deleteAccount({ password: 'x', confirmation: 'DELETE' }), (e) => {
    assert.equal(e.code, 'rate_limited')
    assert.equal(e.retryAfter, 17)
    return true
  })
  assert.equal(localStorage.getItem('authToken'), token)
  assert.ok(auth().user)
  assert.equal(auth().notice, null)
})

test('password_required is surfaced without clearing auth', async () => {
  globalThis.fetch = async () => json({ code: 'password_required', detail: 'Password required' }, 400)
  await assert.rejects(auth().deleteAccount({ confirmation: 'DELETE' }), (e) => e.code === 'password_required')
  assert.ok(auth().session)
  assert.equal(localStorage.getItem('authToken'), token)
})

test('isDeleteConfirmationValid is exact and case-sensitive', () => {
  assert.equal(isDeleteConfirmationValid('DELETE'), true)
  assert.equal(isDeleteConfirmationValid('delete'), false)
  assert.equal(isDeleteConfirmationValid(' DELETE'), false)
  assert.equal(isDeleteConfirmationValid(''), false)
  assert.equal(isDeleteConfirmationValid(undefined), false)
})

test('requiresPassword', () => {
  assert.equal(requiresPassword({ app_metadata: { providers: ['email'] } }), true)
  assert.equal(requiresPassword({ app_metadata: { providers: ['google', 'email'] } }), true)
  assert.equal(requiresPassword({ app_metadata: { providers: ['google'] } }), false)
  assert.equal(requiresPassword({}), true)
  assert.equal(requiresPassword(null), true)
})
