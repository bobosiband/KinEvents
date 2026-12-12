import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/features/auth/store/authStore'
import { useAdminPages } from '@/features/adminPages/useAdminPages'
import { ADMIN_PAGE_PATHS } from '@/features/adminPages/paths'
import { AuthLoading } from './AuthLoading'

export function AdminRoute() {
  const isHydrated = useAuthStore((state) => state.isHydrated)
  const user = useAuthStore((state) => state.user)
  const token = useAuthStore((state) => state.token)
  const isAuthenticated = Boolean(user && token)
  const { pages, isLoading } = useAdminPages()
  const location = useLocation()

  if (!isHydrated) return <AuthLoading />
  if (!isAuthenticated) return <Navigate to="/login" replace />

  // Managers also reach /admin, scoped to pages the backend grants them.
  if (user?.role !== 'admin' && user?.role !== 'manager') {
    return <Navigate to="/home" replace />
  }

  if (isLoading && pages.length === 0) return <AuthLoading />
  if (pages.length === 0) return <Navigate to="/home" replace />

  // Per-page gate: the backend's AdminPagePolicy is authoritative. Anyone
  // hitting a path they don't have is bounced to /admin (their own landing).
  const matchedPage = ADMIN_PAGE_PATHS.find(({ path }) => location.pathname === path)
  if (matchedPage && !pages.includes(matchedPage.id)) {
    return <Navigate to="/admin" replace />
  }

  return <Outlet />
}
