import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router'

import { FullPageLoader } from '@/components/shared/full-page-loader'
import { useAuth } from '@/features/auth/use-auth'
import { safeNextPath } from '@/lib/safe-redirect'

/** Rutas que requieren sesión. Sin sesión → /login, recordando a dónde quería ir. */
export function RequireAuth() {
  const { session, isLoading } = useAuth()
  const location = useLocation()

  if (isLoading) return <FullPageLoader />
  if (!session) {
    const next = `${location.pathname}${location.search}`
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />
  }
  return <Outlet />
}

/** Rutas solo para quien no ha iniciado sesión (login, registro). Con sesión → a la app. */
export function RequireGuest() {
  const { session, isLoading } = useAuth()
  const [searchParams] = useSearchParams()

  if (isLoading) return <FullPageLoader />
  if (session) return <Navigate to={safeNextPath(searchParams.get('next')) ?? '/app'} replace />
  return <Outlet />
}
