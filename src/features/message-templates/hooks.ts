import { useQuery } from '@tanstack/react-query'

import { listMessageTemplates } from '@/features/message-templates/api'

export const messageTemplateKeys = {
  all: (organizationId: string) => ['message-templates', organizationId] as const,
}

export function useMessageTemplates(organizationId: string) {
  return useQuery({
    queryKey: messageTemplateKeys.all(organizationId),
    queryFn: () => listMessageTemplates(organizationId),
    staleTime: 60_000,
  })
}
