import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import {
  getDashboardSummary,
  getPipelineValue,
  getRecentActivity,
  getUnpaidCharges,
} from '@/features/dashboard/api'
import { RECENT_ACTIVITY_LIMIT, type DashboardPeriodCode } from '@/features/dashboard/catalogs'

// Bajo ['dashboard', orgId]. Se refresca cada minuto, como el contador de seguimientos, y después de cualquier
// escritura exitosa (useRefreshDashboardOnWrites, montado en el layout del negocio).
export const dashboardKey = (organizationId: string) => ['dashboard', organizationId] as const

export function useDashboardSummary(organizationId: string, period: DashboardPeriodCode) {
  return useQuery({
    queryKey: [...dashboardKey(organizationId), 'summary', period],
    queryFn: () => getDashboardSummary(organizationId, period),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })
}

export function usePipelineValue(organizationId: string) {
  return useQuery({
    queryKey: [...dashboardKey(organizationId), 'pipeline-value'],
    queryFn: () => getPipelineValue(organizationId),
    refetchInterval: 60_000,
  })
}

export function useRecentActivity(organizationId: string) {
  return useQuery({
    queryKey: [...dashboardKey(organizationId), 'activity'],
    queryFn: () => getRecentActivity(organizationId, RECENT_ACTIVITY_LIMIT),
    refetchInterval: 60_000,
  })
}

/** Marca el panel como desactualizado después de cualquier escritura exitosa en la app (como los seguimientos). */
export function useRefreshDashboardOnWrites(organizationId: string) {
  const queryClient = useQueryClient()
  useEffect(
    () =>
      queryClient.getMutationCache().subscribe((event) => {
        if (event.type === 'updated' && event.action.type === 'success') {
          void queryClient.invalidateQueries({ queryKey: dashboardKey(organizationId) })
        }
      }),
    [queryClient, organizationId],
  )
}

export function useUnpaidCharges(organizationId: string) {
  return useQuery({
    queryKey: [...dashboardKey(organizationId), 'unpaid-charges'],
    queryFn: () => getUnpaidCharges(organizationId),
    refetchInterval: 60_000,
  })
}
