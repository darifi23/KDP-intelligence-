import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './contexts/AuthContext'
import { Layout } from './components/Layout'
import { Skeleton } from './components/ui/Skeleton'
import Login from './pages/Login'
import Register from './pages/Register'
import Dashboard from './pages/Dashboard'
import Sales from './pages/Sales'
import Advertising from './pages/Advertising'
import Trends from './pages/Trends'
import Keywords from './pages/Keywords'
import Research from './pages/Research'
import Competitors from './pages/Competitors'
import Books from './pages/Books'
import BookDetail from './pages/BookDetail'
import Finance from './pages/Finance'
import AiAnalyst from './pages/AiAnalyst'
import Automation from './pages/Automation'
import Imports from './pages/Imports'
import Settings from './pages/Settings'

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-ink-950">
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
  return (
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
  )
}
