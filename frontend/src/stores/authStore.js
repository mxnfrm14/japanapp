import { create } from 'zustand'
import apiClient, { configureAuthHandlers } from '../services/api.js'
import { readSession, saveSession } from '../services/session.js'
import { FEATURES } from '../utils/featureFlags.js'
import { API_ENDPOINTS } from '../utils/constants.js'

let initialization = null
let renewal = null

const toErrorInfo = (error, fallback) => ({
  message: error?.message || fallback,
  code: error?.code ?? null,
  status: error?.status ?? null,
  retryAfter: error?.retryAfter ?? null,
})

// Throws (without any network call) when a not-yet-deployed feature is off.
const requireFeature = (flag) => {
  if (FEATURES[flag]) return
  const error = new Error('This feature is not available yet.')
  error.code = 'feature_disabled'
  error.status = null
  throw error
}

export const useAuthStore = create((set, get) => ({
  user: null,
  session: null,
  isLoading: true,
  error: null,
  errorInfo: null,
  notice: null,
  isRenewalPending: false,
  isRefreshing: false,

  setUser: (user) => set({ user }),
  setSession: (session) => set({ session }),
  setIsLoading: (isLoading) => set({ isLoading }),
  setError: (error) => set({ error }),
  clearError: () => set({ error: null, errorInfo: null }),
  clearNotice: () => set({ notice: null }),

  initializeAuth: () => {
    // StrictMode and concurrent callers must share the same initialization.
    if (initialization) return initialization

    initialization = (async () => {
      set({ isLoading: true, error: null, errorInfo: null })
      const session = readSession()
      if (!session) {
        get().clearAuth()
        return
      }

      try {
        if (session.expires_at && session.expires_at * 1000 <= Date.now()) {
          const extended = await get().requestSessionExtension()
          if (!extended) return
        }
        const response = await apiClient.get('/auth/me')
        const currentSession = readSession()
        if (!currentSession) return
        set({
          user: response.data.user,
          session: get().session?.access_token === currentSession.access_token
            ? get().session : currentSession,
        })
      } catch (error) {
        if (error.response?.status === 401) {
          get().clearAuth('Session expired. Please sign in again.')
        } else {
          set({ error: error.message || 'Unable to load session' })
        }
      } finally {
        set({ isLoading: false })
      }
    })().finally(() => { initialization = null })

    return initialization
  },

  signInWithEmail: async ({ email, password }) => {
    set({ notice: null, isLoading: true, error: null, errorInfo: null })
    try {
      const { data } = await apiClient.post(API_ENDPOINTS.AUTH_LOGIN, { email, password }, { auth: false })
      if (!data?.session?.access_token) throw new Error('Login failed')

      const session = saveSession(data.session)
      set({ user: data.user, session })
      return { error: null }
    } catch (error) {
      set({ error: error.message || 'Login failed', errorInfo: toErrorInfo(error, 'Login failed') })
      return { error }
    } finally {
      set({ isLoading: false })
    }
  },

  signUpWithEmail: async ({ email, password }) => {
    set({ notice: null, isLoading: true, error: null, errorInfo: null })
    try {
      const { data } = await apiClient.post(API_ENDPOINTS.AUTH_SIGNUP, { email, password }, { auth: false })
      if (data?.confirmation_required) {
        // Email confirmation pending: never authenticated, no auto-login attempt.
        return { error: null, signedIn: false, confirmationRequired: true }
      }
      if (data?.session?.access_token) {
        const session = saveSession(data.session)
        set({ user: data.user, session })
        return { error: null, signedIn: true }
      }

      // Signup returns no session: log in right away with the same credentials.
      try {
        const { data: login } = await apiClient.post(API_ENDPOINTS.AUTH_LOGIN, { email, password }, { auth: false })
        if (login?.session?.access_token) {
          const session = saveSession(login.session)
          set({ user: login.user, session })
          return { error: null, signedIn: true }
        }
      } catch (loginError) {
        if (loginError?.code === 'email_not_confirmed') {
          return { error: null, signedIn: false, confirmationRequired: true }
        }
        // Account exists; the user can sign in manually.
      }
      return { error: null, signedIn: false }
    } catch (error) {
      set({ error: error.message || 'Sign-up failed', errorInfo: toErrorInfo(error, 'Sign-up failed') })
      return { error }
    } finally {
      set({ isLoading: false })
    }
  },

  requestSessionExtension: () => {
    if (renewal) return renewal.promise
    if (!localStorage.getItem('authToken') || !localStorage.getItem('authRefreshToken')) {
      get().clearAuth('Session expired. Please sign in again.')
      return Promise.resolve(false)
    }

    let resolve
    const promise = new Promise((done) => { resolve = done })
    renewal = { promise, resolve }
    set({ isRenewalPending: true, isRefreshing: false })
    return promise
  },

  extendSession: async () => {
    if (!renewal || get().isRefreshing) return
    const pending = renewal
    const refreshToken = localStorage.getItem('authRefreshToken')
    set({ isRefreshing: true })

    try {
      const { data } = await apiClient.post('/auth/refresh', {
        refresh_token: refreshToken,
      }, { auth: false })

      // Signing out while a refresh is in flight must not restore the session.
      if (renewal !== pending) return
      if (!data?.session?.access_token || !data.session.refresh_token) {
        // A 200 without a usable session is not retryable.
        get().clearAuth('Unable to extend your session. Please sign in again.')
        return
      }

      const session = saveSession(data.session)
      renewal = null
      set({
        user: { ...get().user, ...data.user },
        session,
        isRenewalPending: false,
        isRefreshing: false,
        error: null,
        errorInfo: null,
      })
      pending.resolve(true)
    } catch (error) {
      if (renewal !== pending) return
      // Rate limit / server / network trouble: keep the session and the pending renewal so it can be retried.
      if (error?.status == null || error?.status === 429 || error?.status >= 500) {
        const info = toErrorInfo(error, 'Unable to extend your session. Please try again.')
        if (error?.status == null) info.message = 'Network error. Check your connection and try again.'
        set({ isRefreshing: false, error: info.message, errorInfo: info })
        return
      }
      get().clearAuth('Unable to extend your session. Please sign in again.')
    }
  },

  requestPasswordReset: async (email) => {
    requireFeature('passwordReset')
    await apiClient.post(API_ENDPOINTS.AUTH_FORGOT_PASSWORD, { email }, { auth: false })
    return { success: true }
  },

  resetPassword: async (tokenHash, password) => {
    requireFeature('passwordReset')
    const { data } = await apiClient.post(API_ENDPOINTS.AUTH_RESET_PASSWORD, {
      token_hash: tokenHash, password,
    }, { auth: false })
    return get().applyAuthResponse(data, 'Password reset failed')
  },

  verifyEmail: async (tokenHash) => {
    requireFeature('emailVerification')
    const { data } = await apiClient.post(API_ENDPOINTS.AUTH_VERIFY_EMAIL, {
      token_hash: tokenHash,
    }, { auth: false })
    return get().applyAuthResponse(data, 'Email verification failed')
  },

  changePassword: async (current, next) => {
    requireFeature('passwordReset')
    await apiClient.post(API_ENDPOINTS.AUTH_CHANGE_PASSWORD, {
      current_password: current, new_password: next,
    })
    return { success: true }
  },

  deleteAccount: async ({ password, confirmation }) => {
    const body = { confirmation }
    if (password) body.password = password
    await apiClient.delete(API_ENDPOINTS.AUTH_DELETE_ACCOUNT, { body: JSON.stringify(body) })
    get().clearAuth()
    set({ notice: 'account_deleted' })
    return { success: true }
  },

  startOAuth: async (provider, codeChallenge, redirectTo) => {
    requireFeature('oauthGoogle')
    const { data } = await apiClient.get(`${API_ENDPOINTS.AUTH_OAUTH}/${encodeURIComponent(provider)}`, {
      params: { redirect_to: redirectTo, code_challenge: codeChallenge },
      auth: false,
    })
    if (!data?.url) throw new Error('OAuth start failed')
    let protocol = ''
    try { protocol = new URL(data.url).protocol } catch { /* invalid URL */ }
    if (protocol !== 'https:' && protocol !== 'http:') throw new Error('OAuth start failed')
    return data.url
  },

  exchangeOAuthCode: async (authCode, codeVerifier) => {
    requireFeature('oauthGoogle')
    const { data } = await apiClient.post(API_ENDPOINTS.AUTH_OAUTH_EXCHANGE, {
      auth_code: authCode, code_verifier: codeVerifier,
    }, { auth: false })
    return get().applyAuthResponse(data, 'OAuth sign-in failed')
  },

  // Stores a {user, session} response exactly like a login; throws if there is no session.
  applyAuthResponse: (data, failureMessage) => {
    if (!data?.session?.access_token) throw new Error(failureMessage)
    const session = saveSession(data.session)
    set({ user: data.user, session, error: null, errorInfo: null })
    return { user: data.user, session }
  },

  signOut: async () => {
    get().clearAuth()
    await apiClient.post('/auth/logout', undefined, { auth: false }).catch(() => null)
    return { error: null }
  },

  clearAuth: (error = null) => {
    localStorage.removeItem('authToken')
    localStorage.removeItem('authRefreshToken')
    const pending = renewal
    renewal = null
    set({
      user: null,
      session: null,
      isLoading: false,
      error,
      errorInfo: null,
      isRenewalPending: false,
      isRefreshing: false,
    })
    pending?.resolve(false)
  },
}))

configureAuthHandlers({
  onUnauthorized: () => useAuthStore.getState().requestSessionExtension(),
  onSessionExpired: () => useAuthStore.getState().clearAuth('Session expired. Please sign in again.'),
})
