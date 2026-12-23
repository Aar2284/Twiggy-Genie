import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../state/AuthContext'
import Spinner from './ui/Spinner'

export default function ProtectedRoute() {
  const { user, token, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <main className="main-content">
        <Spinner />
      </main>
    )
  }
  if (!token || !user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }
  return <Outlet />
}
