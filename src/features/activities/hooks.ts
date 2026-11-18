import { useQuery } from '@tanstack/react-query'

import { listActivities, type ActivityTarget } from '@/features/activities/api'

export const activityKeys = {
  all: (organizationId: string) => ['activities', organizationId] as const,
  target: (organizationId: string, target: ActivityTarget) =>
    ['activities', organizationId, target.kind, target.id] as const,
}

export function useActivities(organizationId: string, target: ActivityTarget, enabled = true) {
  return useQuery({
    queryKey: activityKeys.target(organizationId, target),
    queryFn: () => listActivities(organizationId, target),
    enabled,
  })
}
