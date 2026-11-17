import { useQuery } from '@tanstack/react-query'
import { useOutletContext } from 'react-router'

import { useAuth } from '@/features/auth/use-auth'
import { fetchMyOrganizations, type MyOrganization } from '@/features/organizations/api'

export const myOrganizationsQueryKey = (userId: string) => ['my-organizations', userId] as const

export function useMyOrganizations() {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  return useQuery({
    queryKey: myOrganizationsQueryKey(userId),
    queryFn: () => fetchMyOrganizations(userId),
    enabled: userId !== '',
  })
}

export type OrganizationOutletContext = {
  organization: MyOrganization
  organizations: MyOrganization[]
}

/** Organización activa (la de la URL /app/:orgId), ya verificada como propia por OrganizationLayout. */
export function useCurrentOrganization(): OrganizationOutletContext {
  return useOutletContext<OrganizationOutletContext>()
}

export const LAST_ORGANIZATION_KEY = 'cierreflow.lastOrganizationId'
