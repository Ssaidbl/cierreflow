import { useQuery } from '@tanstack/react-query'

import { dashboardKey } from '@/features/dashboard/hooks'
import { getOnboardingProgress } from '@/features/onboarding/api'

// Bajo ['dashboard', orgId]: useRefreshDashboardOnWrites (layout del negocio) la marca como desactualizada después
// de cualquier escritura, así que el avance se ve al volver a la pantalla o al menú.
export function useOnboardingProgress(organizationId: string, enabled = true) {
  return useQuery({
    queryKey: [...dashboardKey(organizationId), 'onboarding'],
    queryFn: () => getOnboardingProgress(organizationId),
    enabled,
  })
}
