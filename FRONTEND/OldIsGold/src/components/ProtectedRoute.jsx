import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/useAuth'

export function ProtectedRoute({ children, admin = false }) {
  const { user, token, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return <div className="route-loading" role="status">Loading your account...</div>
  }

  if (!token || !user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  if (admin && user.role !== 'admin') {
    return <Navigate to="/home" replace />
  }

  return children
}
