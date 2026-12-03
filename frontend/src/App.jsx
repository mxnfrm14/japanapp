import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useAuthStore } from './stores/authStore'
import LoginPage from './pages/LoginPage'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import AuthCallback from './pages/AuthCallback'
import VerifyEmail from './pages/VerifyEmail'
import { FEATURES } from './utils/featureFlags'
import Home from './pages/Home'
import Kana from './pages/Kana'
import Kanji from './pages/Kanji'
import KanjiDetail from './pages/KanjiDetail'
import Vocabulary from './pages/Vocabulary'
import VocabularyDetail from './pages/VocabularyDetail'
import Flashcards from './pages/Flashcards'
import Diary from './pages/Diary'
import AIChat from './pages/AIChat'
import Settings from './pages/Settings'
import Profile from './pages/Profile'
import Layout from './components/Layout'
import { ThemeProvider } from './contexts/ThemeContext'
import SessionExpiryDialog from './components/SessionExpiryDialog'
import PageTitle from './components/PageTitle'
import LandingPage from './pages/LandingPage'

function ProtectedRoute({ children }) {
  const { user, isLoading } = useAuthStore()

  if (isLoading) {
    return (
      <div role="status" className="flex min-h-screen flex-col items-center justify-center gap-3 text-text-secondary">
        <span className="spinner" aria-hidden="true" />
        <span>Loading...</span>
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  return children
}

function App() {
  const { initializeAuth } = useAuthStore()

  useEffect(() => {
    initializeAuth()
  }, [initializeAuth])

  return (
    <ThemeProvider>
      <BrowserRouter>
        <PageTitle />
        <SessionExpiryDialog />
        <div className="min-h-screen bg-bg">
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            {FEATURES.passwordReset && <Route path="/forgot-password" element={<ForgotPassword />} />}
            {FEATURES.passwordReset && <Route path="/reset-password" element={<ResetPassword />} />}

            {FEATURES.emailVerification && <Route path="/verify-email" element={<VerifyEmail />} />}

            {FEATURES.oauthGoogle && <Route path="/auth/callback" element={<AuthCallback />} />}

            <Route path="/" element={<LandingPage />} />

            <Route path="/app" element={(
              <ProtectedRoute>
                <Layout>
                  <Home />
                </Layout>
              </ProtectedRoute>
            )}
            />

            <Route path="/kana" element={(
              <ProtectedRoute>
                <Layout>
                  <Kana />
                </Layout>
              </ProtectedRoute>
            )}
            />

            <Route path="/kanji" element={(
              <ProtectedRoute>
                <Layout>
                  <Kanji />
                </Layout>
              </ProtectedRoute>
            )}
            />

            <Route path="/kanji/:kanjiId" element={(
              <ProtectedRoute>
                <Layout>
                  <KanjiDetail />
                </Layout>
              </ProtectedRoute>
            )}
            />

            <Route path="/vocabulary" element={(
              <ProtectedRoute>
                <Layout>
                  <Vocabulary />
                </Layout>
              </ProtectedRoute>
            )}
            />

            <Route path="/vocabulary/:vocabularyId" element={(
              <ProtectedRoute>
                <Layout>
                  <VocabularyDetail />
                </Layout>
              </ProtectedRoute>
            )}
            />

            <Route path="/flashcards" element={(
              <ProtectedRoute>
                <Layout>
                  <Flashcards />
                </Layout>
              </ProtectedRoute>
            )}
            />

            <Route path="/diary" element={(
              <ProtectedRoute>
                <Layout>
                  <Diary />
                </Layout>
              </ProtectedRoute>
            )}
            />
            

            <Route path="/ai" element={(
              <ProtectedRoute>
                <Layout>
                  <AIChat />
                </Layout>
              </ProtectedRoute>
            )}
            />

            <Route path="/settings" element={(
              <ProtectedRoute>
                <Layout>
                  <Settings />
                </Layout>
              </ProtectedRoute>
            )}
            />

            <Route path="/profile" element={(
              <ProtectedRoute>
                <Layout>
                  <Profile />
                </Layout>
              </ProtectedRoute>
            )}
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </BrowserRouter>
    </ThemeProvider>
  )
}

export default App
