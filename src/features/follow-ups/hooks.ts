import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import type { FollowUpSummary } from '@/features/follow-ups/channels'
import { countPendingLeads, listPendingLeads } from '@/features/follow-ups/api'
import { countOverdueTasks, listOverdueTasks } from '@/features/tasks/api'

// Claves propias (['follow-ups', orgId, …]), fuera de ['leads', orgId]: la actualización optimista del tablero
// recorre todo lo que cuelga de esa raíz esperando oportunidades. Para que el contador no se quede viejo,
// useRefreshFollowUpsOnWrites las invalida después de cualquier escritura exitosa (mover, editar o borrar una
// oportunidad, completar una tarea…) y además se revisan cada minuto (algo puede vencer con la app abierta).
const REFRESH_MS = 60_000

export const followUpKeys = {
  all: (organizationId: string) => ['follow-ups', organizationId] as const,
  overdueTasksCount: (organizationId: string) =>
    ['follow-ups', organizationId, 'overdue-tasks-count'] as const,
  pendingLeadsCount: (organizationId: string) =>
    ['follow-ups', organizationId, 'pending-leads-count'] as const,
  overdueTasks: (organizationId: string, assigneeId: string | undefined, now: Date) =>
    [
      'follow-ups',
      organizationId,
      'overdue-tasks',
      assigneeId ?? 'todos',
      now.toISOString(),
    ] as const,
  pendingLeads: (organizationId: string, ownerId: string | undefined, now: Date) =>
    ['follow-ups', organizationId, 'pending-leads', ownerId ?? 'todos', now.toISOString()] as const,
}

/** Refresca los seguimientos del negocio después de cualquier escritura exitosa en la app. */
export function useRefreshFollowUpsOnWrites(organizationId: string) {
  const queryClient = useQueryClient()
  useEffect(
    () =>
      queryClient.getMutationCache().subscribe((event) => {
        if (event.type === 'updated' && event.action.type === 'success') {
          void queryClient.invalidateQueries({ queryKey: followUpKeys.all(organizationId) })
        }
      }),
    [queryClient, organizationId],
  )
}

export function useFollowUpSummary(organizationId: string): {
  data: FollowUpSummary | undefined
  isError: boolean
} {
  const tasks = useQuery({
    queryKey: followUpKeys.overdueTasksCount(organizationId),
    queryFn: () => countOverdueTasks(organizationId),
    refetchInterval: REFRESH_MS,
  })
  const leads = useQuery({
    queryKey: followUpKeys.pendingLeadsCount(organizationId),
    queryFn: () => countPendingLeads(organizationId),
    refetchInterval: REFRESH_MS,
  })
  return {
    data:
      tasks.data === undefined || leads.data === undefined
        ? undefined
        : { overdueTasks: tasks.data, pendingLeads: leads.data },
    isError: tasks.isError || leads.isError,
  }
}

export function useOverdueTasks(organizationId: string, now: Date, assigneeId?: string) {
  return useQuery({
    queryKey: followUpKeys.overdueTasks(organizationId, assigneeId, now),
    queryFn: () => listOverdueTasks(organizationId, now, assigneeId),
  })
}

export function usePendingLeads(organizationId: string, now: Date, ownerId?: string) {
  return useQuery({
    queryKey: followUpKeys.pendingLeads(organizationId, ownerId, now),
    queryFn: () => listPendingLeads(organizationId, now, ownerId),
  })
}
