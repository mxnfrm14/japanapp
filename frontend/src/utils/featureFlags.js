// Features whose backend endpoints are not deployed yet. Enable them in the
// environment only once the matching backend contract is live.
// `import.meta.env` is undefined under plain Node (tests), hence the `?.`.
const env = import.meta.env ?? {}

export const FEATURES = {
  passwordReset: env.VITE_FEATURE_PASSWORD_RESET === 'true',
  oauthGoogle: env.VITE_FEATURE_OAUTH_GOOGLE === 'true',
  emailVerification: env.VITE_FEATURE_EMAIL_VERIFICATION === 'true',
}

export const isFeatureEnabled = (name) => FEATURES[name] === true
