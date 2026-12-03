import assert from 'node:assert/strict'
import { beforeEach, afterEach, mock, test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import apiClient from '../src/services/api.js'
import { useAuthStore } from '../src/stores/authStore.js'
import { FEATURES } from '../src/utils/featureFlags.js'
import { getTokenExpiry, saveSession } from '../src/services/session.js'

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
const token = (exp) => `header.${btoa(JSON.stringify({ exp }))}.signature`
const oldToken = token(1)
const newToken = token(Math.floor(Date.now() / 1000) + 3600)
const user = { id: 'test-user', email: 'test@example.com' }
const renewed = { user, session: { access_token: newToken, refresh_token: 'rotated-refresh', expires_in: 3600 } }
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
})
const waitForPrompt = async () => {
  for (let i = 0; i < 20 && !auth().isRenewalPending; i++) await setImmediate()
  assert.equal(auth().isRenewalPending, true)
}
const seedSession = () => {
  const session = saveSession({ access_token: oldToken, refresh_token: 'original-refresh' })
  useAuthStore.setState({ user, session })
}

beforeEach(() => {
  auth().clearAuth()
  storage.clear()
})
afterEach(() => {
  FEATURES.passwordReset = false
  FEATURES.oauthGoogle = false
  FEATURES.emailVerification = false
  auth().clearAuth()
  mock.restoreAll()
})

test('expired startup shares initialization and keeps the renewed session', async () => {
  seedSession()
  useAuthStore.setState({ user: null, session: null })
  let refreshes = 0
  mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/auth/refresh')) {
      refreshes++
      assert.equal(options.headers.Authorization, undefined)
      assert.deepEqual(JSON.parse(options.body), { refresh_token: 'original-refresh' })
      return json(renewed)
    }
    return options.headers.Authorization === `Bearer ${newToken}`
      ? json({ user: { ...user, display_name: 'Test profile' } }) : json({}, 401)
  })

  const first = auth().initializeAuth()
  assert.equal(first, auth().initializeAuth())
  await waitForPrompt()
  assert.equal(refreshes, 0, 'renewal waits for consent')
  await auth().extendSession()
  await first
  assert.equal(refreshes, 1)
  assert.equal(auth().user.display_name, 'Test profile')
  assert.equal(auth().session.access_token, newToken)
  assert.equal(auth().session.refresh_token, 'rotated-refresh')
  assert.equal(auth().session.expires_at * 1000, getTokenExpiry(newToken))
  assert.equal(auth().isLoading, false)
})

test('a valid session initializes without asking for renewal', async () => {
  saveSession({ access_token: newToken, refresh_token: 'valid-refresh' })
  mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.endsWith('/auth/me'), true)
    assert.equal(options.headers.Authorization, `Bearer ${newToken}`)
    return json({ user })
  })
  await auth().initializeAuth()
  assert.deepEqual(auth().user, user)
  assert.equal(auth().session.refresh_token, 'valid-refresh')
  assert.equal(auth().isRenewalPending, false)
})

test('startup 401 renews and never restores the old access token', async () => {
  localStorage.setItem('authToken', 'token-without-local-expiry')
  localStorage.setItem('authRefreshToken', 'original-refresh')
  mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/auth/refresh')) return json(renewed)
    return options.headers.Authorization === `Bearer ${newToken}`
      ? json({ user }) : json({}, 401)
  })
  const initialization = auth().initializeAuth()
  await waitForPrompt()
  await auth().extendSession()
  await initialization
  assert.equal(auth().session.access_token, newToken)
  assert.equal(auth().session.refresh_token, 'rotated-refresh')
})

test('concurrent 401s and late responses use one prompt and one refresh', async () => {
  seedSession()
  let releaseLateResponse
  let refreshes = 0
  let prompts = 0
  const unsubscribe = useAuthStore.subscribe((state, previous) => {
    if (state.isRenewalPending && !previous.isRenewalPending) prompts++
  })
  mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/auth/refresh')) {
      refreshes++
      return json(renewed)
    }
    if (options.headers.Authorization === `Bearer ${oldToken}`) {
      if (url.endsWith('/late')) {
        return new Promise((resolve) => { releaseLateResponse = () => resolve(json({}, 401)) })
      }
      return json({}, 401)
    }
    if (url.includes('/save')) {
      assert.equal(url.endsWith('/save?draft=1'), true)
      assert.equal(options.method, 'POST')
      assert.deepEqual(JSON.parse(options.body), { text: 'Keep this draft' })
    }
    return json({ success: true })
  })

  try {
    const requests = [apiClient.get('/one'), apiClient.post('/save', { text: 'Keep this draft' }, { params: { draft: 1 } }), apiClient.get('/late')]
    await waitForPrompt()
    await Promise.all([auth().extendSession(), auth().extendSession()])
    releaseLateResponse()
    const responses = await Promise.all(requests)
    assert.equal(responses.every(({ status }) => status === 200), true)
    assert.equal(refreshes, 1)
    assert.equal(prompts, 1)
    assert.equal(localStorage.getItem('authRefreshToken'), 'rotated-refresh')
  } finally {
    unsubscribe()
  }
})

test('declining signs out and releases every waiting request', async () => {
  seedSession()
  const paths = []
  mock.method(globalThis, 'fetch', async (url) => {
    paths.push(url)
    return url.endsWith('/auth/logout') ? json({ success: true }) : json({}, 401)
  })
  const result = Promise.allSettled([apiClient.get('/one'), apiClient.get('/two')])
  await waitForPrompt()
  await auth().signOut()
  assert.equal((await result).every(({ status }) => status === 'rejected'), true)
  assert.equal(paths.some((path) => path.endsWith('/auth/refresh')), false)
  assert.equal(storage.size, 0)
  assert.equal(auth().user, null)
  assert.equal(auth().isRenewalPending, false)
})

for (const failure of ['invalid-refresh', 'invalid-response']) {
  test(`renewal failure (${failure}) clears the session without retry loops`, async () => {
    seedSession()
    let refreshes = 0
    mock.method(globalThis, 'fetch', async (url) => {
      if (!url.endsWith('/auth/refresh')) return json({}, 401)
      refreshes++
      if (failure === 'network') throw new TypeError('Failed to fetch')
      return failure === 'invalid-response' ? json({ session: {} }) : json({}, 401)
    })
    const result = Promise.allSettled([apiClient.get('/protected')])
    await waitForPrompt()
    await auth().extendSession()
    assert.equal((await result)[0].status, 'rejected')
    assert.equal(refreshes, 1)
    assert.equal(storage.size, 0)
    assert.equal(auth().user, null)
    assert.match(auth().error, /sign in again/)
  })
}

test('network error during renewal keeps the session and allows a retry', async () => {
  seedSession()
  let refreshes = 0
  mock.method(globalThis, 'fetch', async (url) => {
    if (!url.endsWith('/auth/refresh')) return json({}, 401)
    refreshes++
    if (refreshes === 1) throw new TypeError('Failed to fetch')
    return json(renewed)
  })
  const result = apiClient.get('/protected').catch((error) => error)
  await waitForPrompt()
  await auth().extendSession()
  assert.equal(refreshes, 1)
  assert.equal(auth().isRenewalPending, true)
  assert.equal(auth().isRefreshing, false)
  assert.equal(storage.get('authToken'), oldToken)
  assert.equal(auth().errorInfo.message, 'Network error. Check your connection and try again.')
  assert.equal(auth().error, 'Network error. Check your connection and try again.')
  assert.equal(auth().errorInfo.status, null)
  await auth().extendSession()
  assert.equal(refreshes, 2)
  assert.equal(auth().isRenewalPending, false)
  await result
})

test('missing refresh token signs out without proposing an impossible renewal', async () => {
  seedSession()
  localStorage.removeItem('authRefreshToken')
  mock.method(globalThis, 'fetch', async () => json({}, 401))
  await assert.rejects(apiClient.get('/protected'))
  assert.equal(auth().isRenewalPending, false)
  assert.equal(auth().user, null)
  assert.equal(storage.size, 0)
})

test('a retried request still returning 401 signs out after one retry', async () => {
  seedSession()
  let attempts = 0
  mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/auth/refresh')) return json(renewed)
    attempts++
    return json({}, 401)
  })
  const result = Promise.allSettled([apiClient.get('/protected')])
  await waitForPrompt()
  await auth().extendSession()
  assert.equal((await result)[0].status, 'rejected')
  assert.equal(attempts, 2)
  assert.equal(storage.size, 0)
  assert.equal(auth().isRenewalPending, false)
})

test('invalid login credentials show an error without starting session renewal', async () => {
  seedSession()
  mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.headers.Authorization, undefined)
    return json({ detail: 'Invalid credentials' }, 401)
  })
  const result = await auth().signInWithEmail({ email: user.email, password: 'incorrect' })
  assert.equal(result.error.message, 'Invalid credentials')
  assert.equal(auth().isRenewalPending, false)
})

test('signing out during refresh cannot restore the session', async () => {
  seedSession()
  let finishRefresh
  mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/auth/refresh')) {
      return new Promise((resolve) => { finishRefresh = () => resolve(json(renewed)) })
    }
    return json({ success: true })
  })
  const pending = auth().requestSessionExtension()
  const refresh = auth().extendSession()
  await auth().signOut()
  finishRefresh()
  await refresh
  assert.equal(await pending, false)
  assert.equal(auth().user, null)
  assert.equal(storage.size, 0)
})

test('signup without a session logs in automatically', async () => {
  const paths = []
  mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.Authorization, undefined)
    paths.push(url.split('/').slice(-2).join('/'))
    if (url.endsWith('/auth/signup')) return json({ session: null, user })
    assert.deepEqual(JSON.parse(options.body), { email: user.email, password: 'secret12' })
    return json(renewed)
  })
  const result = await auth().signUpWithEmail({ email: user.email, password: 'secret12' })
  assert.deepEqual(result, { error: null, signedIn: true })
  assert.deepEqual(paths, ['auth/signup', 'auth/login'])
  assert.equal(localStorage.getItem('authToken'), newToken)
  assert.equal(localStorage.getItem('authRefreshToken'), 'rotated-refresh')
  assert.deepEqual(auth().user, user)
  assert.equal(auth().error, null)
})

test('signup followed by a failing login reports signedIn false without error', async () => {
  mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.Authorization, undefined)
    return url.endsWith('/auth/signup') ? json({ session: null, user }) : json({ detail: 'nope' }, 401)
  })
  const result = await auth().signUpWithEmail({ email: user.email, password: 'secret12' })
  assert.deepEqual(result, { error: null, signedIn: false })
  assert.equal(storage.size, 0)
  assert.equal(auth().error, null)
  assert.equal(auth().user, null)
  assert.equal(auth().isRenewalPending, false)
})

test('signup returning a session skips the login call', async () => {
  let calls = 0
  mock.method(globalThis, 'fetch', async (url, options) => {
    calls++
    assert.equal(url.endsWith('/auth/signup'), true)
    assert.equal(options.headers.Authorization, undefined)
    return json(renewed)
  })
  const result = await auth().signUpWithEmail({ email: user.email, password: 'secret12' })
  assert.deepEqual(result, { error: null, signedIn: true })
  assert.equal(calls, 1)
  assert.equal(localStorage.getItem('authToken'), newToken)
})

test('signup rejected with 422 returns the error and never calls login', async () => {
  let calls = 0
  mock.method(globalThis, 'fetch', async (url) => {
    calls++
    assert.equal(url.endsWith('/auth/signup'), true)
    return json({ detail: 'User already registered' }, 422)
  })
  const result = await auth().signUpWithEmail({ email: user.email, password: 'secret12' })
  assert.equal(result.error.message, 'User already registered')
  assert.equal(result.signedIn, undefined)
  assert.equal(calls, 1)
  assert.equal(localStorage.getItem('authToken'), null)
  assert.equal(auth().error, 'User already registered')
  assert.equal(auth().user, null)
})

test('feature flags default to off', () => {
  assert.deepEqual(FEATURES, { passwordReset: false, oauthGoogle: false, emailVerification: false })
})

test('disabled features throw feature_disabled without any network call', async () => {
  const fetchMock = mock.method(globalThis, 'fetch', async () => json({}))
  const calls = [
    () => auth().requestPasswordReset('a@b.co'),
    () => auth().resetPassword('hash', 'secret12'),
    () => auth().changePassword('old', 'new'),
    () => auth().verifyEmail('hash'),
    () => auth().startOAuth('google', 'challenge', 'http://x/cb'),
    () => auth().exchangeOAuthCode('code', 'verifier'),
  ]
  for (const call of calls) {
    await assert.rejects(call(), (error) => error.code === 'feature_disabled')
  }
  assert.equal(fetchMock.mock.callCount(), 0)
})

test('enabled password features hit the right endpoints with the right payload', async () => {
  FEATURES.passwordReset = true
  seedSession()
  useAuthStore.setState({ user, session: auth().session })
  const seen = []
  mock.method(globalThis, 'fetch', async (url, options) => {
    seen.push({ path: url.replace(/^https?:\/\/[^/]+/, ''), body: JSON.parse(options.body), auth: options.headers.Authorization })
    return json({ success: true })
  })
  await auth().requestPasswordReset('a@b.co')
  await auth().changePassword('old', 'new')
  assert.deepEqual(seen[0], { path: '/auth/forgot-password', body: { email: 'a@b.co' }, auth: undefined })
  assert.equal(seen[1].path, '/auth/change-password')
  assert.deepEqual(seen[1].body, { current_password: 'old', new_password: 'new' })
  assert.equal(seen[1].auth, `Bearer ${oldToken}`)
})

test('resetPassword saves the session and surfaces invalid token codes', async () => {
  FEATURES.passwordReset = true
  mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.endsWith('/auth/reset-password'), true)
    assert.deepEqual(JSON.parse(options.body), { token_hash: 'hash', password: 'secret12' })
    return json(renewed)
  })
  await auth().resetPassword('hash', 'secret12')
  assert.equal(localStorage.getItem('authToken'), newToken)
  assert.equal(localStorage.getItem('authRefreshToken'), 'rotated-refresh')
  assert.deepEqual(auth().user, user)

  mock.restoreAll()
  mock.method(globalThis, 'fetch', async () => json({ detail: 'Bad link', code: 'invalid_or_expired_token' }, 400))
  await assert.rejects(auth().resetPassword('bad', 'secret12'), (error) => error.code === 'invalid_or_expired_token')
})

test('verifyEmail posts the hash without auth and saves the session', async () => {
  FEATURES.emailVerification = true
  mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.endsWith('/auth/verify-email'), true)
    assert.deepEqual(JSON.parse(options.body), { token_hash: 'hash' })
    assert.equal(options.headers.Authorization, undefined)
    return json(renewed)
  })
  await auth().verifyEmail('hash')
  assert.equal(localStorage.getItem('authToken'), newToken)
  assert.equal(localStorage.getItem('authRefreshToken'), 'rotated-refresh')
  assert.deepEqual(auth().user, user)

  mock.restoreAll()
  mock.method(globalThis, 'fetch', async () => json({ detail: 'Bad link', code: 'invalid_or_expired_token' }, 400))
  await assert.rejects(auth().verifyEmail('bad'), (error) => error.code === 'invalid_or_expired_token')
})

test('oauth start and exchange use the right endpoints and save the session', async () => {
  FEATURES.oauthGoogle = true
  const seen = []
  mock.method(globalThis, 'fetch', async (url, options) => {
    seen.push({ url, method: options.method, body: options.body })
    return url.includes('/auth/oauth/exchange') ? json(renewed) : json({ url: 'https://accounts.example/auth' })
  })
  const url = await auth().startOAuth('google', 'challenge', 'http://localhost:5173/cb')
  assert.equal(url, 'https://accounts.example/auth')
  assert.equal(seen[0].method, 'GET')
  const parsed = new URL(seen[0].url)
  assert.equal(parsed.pathname, '/auth/oauth/google')
  assert.equal(parsed.searchParams.get('code_challenge'), 'challenge')
  assert.equal(parsed.searchParams.get('redirect_to'), 'http://localhost:5173/cb')

  await auth().exchangeOAuthCode('code', 'verifier')
  assert.deepEqual(JSON.parse(seen[1].body), { auth_code: 'code', code_verifier: 'verifier' })
  assert.equal(localStorage.getItem('authToken'), newToken)
  assert.deepEqual(auth().user, user)
})

for (const status of [429, 503]) {
  test(`refresh ${status} keeps the session and reports the error`, async () => {
    seedSession()
    mock.method(globalThis, 'fetch', async (url) => (
      url.endsWith('/auth/refresh') ? json({ detail: 'slow down' }, status) : json({}, 401)
    ))
    apiClient.get('/protected').catch(() => null)
    await waitForPrompt()
    await auth().extendSession()
    assert.equal(localStorage.getItem('authRefreshToken'), 'original-refresh')
    assert.equal(auth().isRefreshing, false)
    assert.equal(auth().isRenewalPending, true)
    assert.equal(auth().errorInfo.status, status)
    if (status === 429) {
      assert.equal(auth().errorInfo.code, 'rate_limited')
      assert.equal(typeof auth().errorInfo.retryAfter, 'number')
    }
    assert.notEqual(auth().user, null)
  })
}

test('login errors keep code and retryAfter in errorInfo', async () => {
  mock.method(globalThis, 'fetch', async () => json({ detail: 'Too many', retry_after: 12 }, 429))
  const result = await auth().signInWithEmail({ email: user.email, password: 'x' })
  assert.equal(result.error.code, 'rate_limited')
  assert.equal(result.error.retryAfter, 12)
  assert.equal(auth().errorInfo.retryAfter, 12)
})

test('signup with confirmation_required does not authenticate or log in', async () => {
  let calls = 0
  mock.method(globalThis, 'fetch', async () => {
    calls++
    return json({ user, session: null, confirmation_required: true })
  })
  const result = await auth().signUpWithEmail({ email: user.email, password: 'secret12' })
  assert.deepEqual(result, { error: null, signedIn: false, confirmationRequired: true })
  assert.equal(calls, 1)
  assert.equal(auth().user, null)
  assert.equal(storage.size, 0)
})

test('signup auto-login blocked by email_not_confirmed reports confirmationRequired', async () => {
  mock.method(globalThis, 'fetch', async (url) => (
    url.endsWith('/auth/signup') ? json({ session: null, user })
      : json({ detail: 'confirm', code: 'email_not_confirmed' }, 400)
  ))
  const result = await auth().signUpWithEmail({ email: user.email, password: 'secret12' })
  assert.deepEqual(result, { error: null, signedIn: false, confirmationRequired: true })
  assert.equal(auth().user, null)
})

test('startOAuth rejects non-http(s) and invalid URLs from the backend', async () => {
  FEATURES.oauthGoogle = true
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'not a url']) {
    mock.method(globalThis, 'fetch', async () => json({ url: bad }))
    await assert.rejects(auth().startOAuth('google', 'c', 'http://x/cb'), /OAuth start failed/)
    mock.restoreAll()
  }
})

test('clearError resets error and errorInfo', () => {
  useAuthStore.setState({ error: 'boom', errorInfo: { code: 'x' } })
  auth().clearError()
  assert.equal(auth().error, null)
  assert.equal(auth().errorInfo, null)
})
