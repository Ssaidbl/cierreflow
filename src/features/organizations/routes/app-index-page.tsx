import { Navigate } from 'react-router'

import { ErrorState } from '@/components/shared/error-state'
import { FullPageLoader } from '@/components/shared/full-page-loader'
import { LAST_ORGANIZATION_KEY, useMyOrganizations } from '@/features/organizations/hooks'
import { readLocal } from '@/lib/storage'

/** /app: lleva al último negocio usado, al primero, o a "Crear tu negocio" si no tiene ninguno. */
export function AppIndexPage() {
  const organizations = useMyOrganizations()

  if (organizations.isPending) return <FullPageLoader />
  if (organizations.isError) {
    return <ErrorState error={organizations.error} onRetry={() => void organizations.refetch()} />
  }

  const list = organizations.data
  if (list.length === 0) return <Navigate to="/app/nuevo" replace />

  const lastId = readLocal(LAST_ORGANIZATION_KEY)
  const target = list.find((organization) => organization.id === lastId) ?? list[0]
  return <Navigate to={`/app/${target?.id ?? ''}`} replace />
}
