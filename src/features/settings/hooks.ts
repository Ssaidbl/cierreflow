import { useQuery } from '@tanstack/react-query'

import { getOrganizationPreferences } from '@/features/settings/api'

/** Raíz de las consultas de organization_settings (también la usan los días de seguimiento de leads). */
export const organizationSettingsKey = (organizationId: string) =>
  ['organization-settings', organizationId] as const

export function useOrganizationPreferences(organizationId: string) {
  return useQuery({
    queryKey: [...organizationSettingsKey(organizationId), 'preferences'] as const,
    queryFn: () => getOrganizationPreferences(organizationId),
    staleTime: 5 * 60_000,
    enabled: organizationId !== '',
  })
}
