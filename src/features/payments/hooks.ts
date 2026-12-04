import { useQuery } from '@tanstack/react-query'

import { getPaymentsConfig } from '@/features/payments/api'

export const paymentKeys = {
  config: (organizationId: string) => ['payments', organizationId, 'config'] as const,
  lead: (organizationId: string, leadId: string) =>
    ['payments', organizationId, 'lead', leadId] as const,
  quoteLink: (organizationId: string, leadId: string) =>
    ['payments', organizationId, 'quote-link', leadId] as const,
}

/** ¿Se puede cobrar con CoDi en este negocio y hasta cuánto? (Worker, GET …/payments/config) */
export function usePaymentsConfig(organizationId: string) {
  return useQuery({
    queryKey: paymentKeys.config(organizationId),
    queryFn: () => getPaymentsConfig(organizationId),
    staleTime: 60_000,
    retry: false,
  })
}
