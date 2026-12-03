// API Endpoints
export const API_ENDPOINTS = {
  HEALTH: '/health',
  AUTH_LOGIN: '/auth/login',
  AUTH_LOGOUT: '/auth/logout',
  AUTH_REFRESH: '/auth/refresh',
  AUTH_SIGNUP: '/auth/signup',
  AUTH_FORGOT_PASSWORD: '/auth/forgot-password',
  AUTH_RESET_PASSWORD: '/auth/reset-password',
  AUTH_CHANGE_PASSWORD: '/auth/change-password',
  AUTH_VERIFY_EMAIL: '/auth/verify-email',
  AUTH_OAUTH: '/auth/oauth', // GET /auth/oauth/{provider}
  AUTH_OAUTH_EXCHANGE: '/auth/oauth/exchange',
  AUTH_DELETE_ACCOUNT: '/auth/account',
  DASHBOARD_SUMMARY: '/dashboard/summary',
  VOCABULARY_LIST: '/vocabulary/list',
  FLASHCARDS_DUE: '/flashcards/due',
  FLASHCARDS_SUBMIT: '/flashcards/submit',
  AI_CHAT: '/ai/chat',
  AI_INLINE: '/ai/inline',
}

// Learning Levels
export const LEARNING_LEVELS = {
  BEGINNER: 'beginner',
  INTERMEDIATE: 'intermediate',
  ADVANCED: 'advanced',
}

// Flashcard States
export const ANSWER_QUALITY = {
  FORGOT: 0,
  HARD: 1,
  GOOD: 2,
  EASY: 3,
}

// Deck Visibility
export const DECK_VISIBILITY = {
  PRIVATE: 'private',
  PUBLIC: 'public',
}
