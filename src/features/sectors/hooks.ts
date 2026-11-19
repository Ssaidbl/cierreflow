import { useQuery } from '@tanstack/react-query'

import { listBusinessSectors, listSectorMessageTemplates } from '@/features/sectors/api'

// El catálogo cambia solo con migraciones: se guarda en caché toda la sesión.
export const sectorKeys = {
  all: ['business-sectors'] as const,
  messages: (sectorCode: string) => ['business-sectors', sectorCode, 'messages'] as const,
}

export function useBusinessSectors() {
  return useQuery({ queryKey: sectorKeys.all, queryFn: listBusinessSectors, staleTime: Infinity })
}

export function useSectorMessageTemplates(sectorCode: string | null) {
  return useQuery({
    queryKey: sectorKeys.messages(sectorCode ?? ''),
    queryFn: () => listSectorMessageTemplates(sectorCode ?? ''),
    enabled: sectorCode !== null,
    staleTime: Infinity,
  })
}
