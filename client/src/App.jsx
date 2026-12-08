import { Suspense, lazy, useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './contexts/AuthContext'
import { Layout } from './components/Layout'
import { Skeleton } from './components/ui/Skeleton'
import { receiveSharedFile } from './lib/sharedFile'
// Login/Register stay eager: they are the entry point for logged-out users
// and are small, so lazy-loading them would only delay first paint.
// Every other page is lazy-loaded — see the chunks in dist/ after build.
import Login from './pages/Login'
import Register from './pages/Register'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Sales = lazy(() => import('./pages/Sales'))
const Advertising = lazy(() => import('./pages/Advertising'))
const Trends = lazy(() => import('./pages/Trends'))
const Keywords = lazy(() => import('./pages/Keywords'))
const Research = lazy(() => import('./pages/Research'))
const Competitors = lazy(() => import('./pages/Competitors'))
const Books = lazy(() => import('./pages/Books'))
const BookDetail = lazy(() => import('./pages/BookDetail'))
const Finance = lazy(() => import('./pages/Finance'))
const AiAnalyst = lazy(() => import('./pages/AiAnalyst'))
const Automation = lazy(() => import('./pages/Automation'))
const Imports = lazy(() => import('./pages/Imports'))
const Settings = lazy(() => import('./pages/Settings'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))

// Shown while a lazy page chunk loads (first visit to that route).
function PageFallback() {
  return (
    <div className="animate-rise space-y-4 p-6" aria-label="Loading page">
      <Skeleton className="h-8 w-56" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  )
}

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 dark:bg-ink-950">
        <div className="w-full max-w-md space-y-3 px-6">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    )
  }
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />
  return children
}

function PublicRoute({ children }) {
  const { user, loading } = useAuth()
  if (loading) return null
  if (user) return <Navigate to="/dashboard" replace />
  return children
}

export default function App() {
  // Entry point the Android app calls when the user shares a report file
  // into the app: window.__kdpReceiveSharedFile(name, base64).
  useEffect(() => {
    window.__kdpReceiveSharedFile = (name, base64) => receiveSharedFile(name, base64)
    return () => {
      delete window.__kdpReceiveSharedFile
    }
  }, [])

  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route
          path="/login"
          element={
            <PublicRoute>
              <Login />
            </PublicRoute>
          }
        />
        <Route
          path="/register"
          element={
            <PublicRoute>
              <Register />
            </PublicRoute>
          }
        />
        <Route
          path="/reset-password"
          element={
            <PublicRoute>
              <ResetPassword />
            </PublicRoute>
          }
        />
        <Route
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/sales" element={<Sales />} />
          <Route path="/advertising" element={<Advertising />} />
          <Route path="/trends" element={<Trends />} />
          <Route path="/keywords" element={<Keywords />} />
          <Route path="/research" element={<Research />} />
          <Route path="/competitors" element={<Competitors />} />
          <Route path="/books" element={<Books />} />
          <Route path="/books/:id" element={<BookDetail />} />
          <Route path="/finance" element={<Finance />} />
          <Route path="/ai-analyst" element={<AiAnalyst />} />
          <Route path="/automation" element={<Automation />} />
          <Route path="/imports" element={<Imports />} />
          <Route path="/settings" element={<Settings />} />
        </Route>
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </Suspense>
  )
}
