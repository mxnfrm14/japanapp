import { DEFAULT_RETRY_AFTER } from '../utils/cooldown.js'

const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL || 'http://localhost:8000'

let authHandlers = {}

export const configureAuthHandlers = (handlers) => {
  authHandlers = handlers
}

const RATE_LIMIT_MESSAGE = 'Too many requests. Please wait a moment and try again.'

const messageFromDetail = (item) => {
  if (typeof item === 'string') return item.trim()
  if (!item || typeof item !== 'object') return ''
  const msg = typeof item.msg === 'string' ? item.msg : typeof item.message === 'string' ? item.message : ''
  if (!msg) return ''
  const field = Array.isArray(item.loc)
    ? item.loc.filter((part) => typeof part === 'string' && !['body', 'query', 'path'].includes(part)).join('.')
    : ''
  return field ? `${field}: ${msg}` : msg
}

export const extractErrorMessage = (data, fallback = 'Request failed') => {
  if (typeof data === 'string') return data.trim() || fallback
  if (!data || typeof data !== 'object') return fallback
  const { detail } = data
  if (typeof detail === 'string' && detail.trim()) return detail
  if (Array.isArray(detail)) {
    const message = detail.map(messageFromDetail).find(Boolean)
    if (message) return message
  } else if (detail && typeof detail === 'object') {
    const message = messageFromDetail(detail)
    if (message) return message
  }
  if (typeof data.message === 'string' && data.message.trim()) return data.message
  return fallback
}

const toSeconds = (value) => {
  const number = typeof value === 'string' ? (value.trim() === '' ? NaN : Number(value)) : value
  return Number.isFinite(number) && number >= 0 ? Math.ceil(number) : null
}

export const parseRetryAfter = (bodyValue, headerValue) => {
  const fromBody = toSeconds(bodyValue)
  if (fromBody !== null) return Math.max(1, fromBody)
  if (headerValue) {
    const fromHeader = toSeconds(headerValue)
    if (fromHeader !== null) return Math.max(1, fromHeader)
    const date = Date.parse(headerValue)
    if (!Number.isNaN(date)) return Math.max(1, Math.ceil((date - Date.now()) / 1000))
  }
  return DEFAULT_RETRY_AFTER
}

const buildHeaders = (headers = {}, token) => {
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  }
}

const buildQueryString = (params = {}) => {
  const searchParams = new URLSearchParams()

  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') {
      return
    }

    searchParams.append(key, String(value))
  })

  const queryString = searchParams.toString()
  return queryString ? `?${queryString}` : ''
}

const request = async (path, options = {}, retried = false) => {
  const { params, auth = true, ...fetchOptions } = options
  const token = auth ? localStorage.getItem('authToken') : null
  const response = await fetch(`${API_BASE_URL}${path}${buildQueryString(params)}`, {
    ...fetchOptions,
    headers: buildHeaders(fetchOptions.headers, token),
  })

  const contentType = response.headers.get('content-type') || ''
  const data = response.status === 204
    ? null
    : contentType.includes('application/json')
      ? await response.json()
      : await response.text()

  if (!response.ok) {
    if (response.status === 401 && auth && token) {
      const currentToken = localStorage.getItem('authToken')
      // A concurrent request may already have renewed this token.
      if (!retried && currentToken && (
        currentToken !== token || await authHandlers.onUnauthorized?.()
      )) {
        return request(path, options, true)
      }
      if (retried) authHandlers.onSessionExpired?.()
    }

    const isRateLimited = response.status === 429
    const body = data && typeof data === 'object' ? data : null
    const error = new Error(extractErrorMessage(
      data,
      isRateLimited ? RATE_LIMIT_MESSAGE : 'Request failed',
    ))
    error.status = response.status
    error.code = isRateLimited ? 'rate_limited' : (body?.code ?? null)
    error.data = data
    if (isRateLimited) {
      error.retryAfter = parseRetryAfter(body?.retry_after, response.headers.get('retry-after'))
    }
    error.response = {
      status: response.status,
      data,
    }
    throw error
  }

  return { data, status: response.status }
}

const apiClient = {
  get: (path, options = {}) => request(path, { ...options, method: 'GET' }),
  post: (path, body, options = {}) =>
    request(path, {
      ...options,
      method: 'POST',
      body: JSON.stringify(body),
    }),
  put: (path, body, options = {}) =>
    request(path, {
      ...options,
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  delete: (path, options = {}) => request(path, { ...options, method: 'DELETE' }),
}

export default apiClient
