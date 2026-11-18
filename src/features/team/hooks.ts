import { useQuery, useQueryClient } from '@tanstack/react-query'

import { useAuth } from '@/features/auth/use-auth'
import { myOrganizationsQueryKey } from '@/features/organizations/hooks'
import { teamKey } from '@/features/organizations/team'
import { getMemberCapacity, listPendingInvitations } from '@/features/team/api'

// Bajo ['team', orgId]: invalidar teamKey refresca el equipo, las invitaciones y los lugares.
export const invitationsKey = (organizationId: string) =>
  [...teamKey(organizationId), 'invitations'] as const
export const capacityKey = (organizationId: string) =>
  [...teamKey(organizationId), 'capacity'] as const

export function usePendingInvitations(organizationId: string, enabled: boolean) {
  return useQuery({
    queryKey: invitationsKey(organizationId),
    queryFn: () => listPendingInvitations(organizationId),
    enabled,
  })
}

export function useMemberCapacity(organizationId: string, enabled: boolean) {
  return useQuery({
    queryKey: capacityKey(organizationId),
    queryFn: () => getMemberCapacity(organizationId),
    enabled,
  })
}

/** Después de cambiar el equipo: el equipo, las invitaciones, los lugares y (si cambió mi rol) mis negocios. */
export function useRefreshTeam(organizationId: string) {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: teamKey(organizationId) }),
      queryClient.invalidateQueries({ queryKey: myOrganizationsQueryKey(user?.id ?? '') }),
    ])
  }
}
