import { useQuery } from '@tanstack/react-query'

import {
  getBusinessDetails,
  getOrganizationPreferences,
  getSubscriptionDates,
} from '@/features/settings/api'

/** Datos del negocio (Configuración → Negocio); el giro también lo usa Configuración → Embudo. */
export const businessKey = (organizationId: string) => ['business', organizationId] as const

/** "Aplicar plantilla de mi giro": el editor del embudo desactiva sus botones mientras está en curso. */
export const applySectorTemplateKey = (organizationId: string) =>
  ['apply-sector-template', organizationId] as const

export function useBusinessDetails(organizationId: string) {
  return useQuery({
    queryKey: businessKey(organizationId),
    queryFn: () => getBusinessDetails(organizationId),
  })
}

/** Raíz de las consultas de organization_settings (también la usan los días de seguimiento de leads). */
export const organizationSettingsKey = (organizationId: string) =>
  ['organization-settings', organizationId] as const

/** Estado y fechas del plan (aviso de pago vencido). Solo se usa con Owner y Admin. */
export function useSubscriptionDates(organizationId: string) {
  return useQuery({
    queryKey: ['subscription-dates', organizationId] as const,
    queryFn: () => getSubscriptionDates(organizationId),
    staleTime: 5 * 60_000,
  })
}

export function useOrganizationPreferences(organizationId: string) {
  return useQuery({
    queryKey: [...organizationSettingsKey(organizationId), 'preferences'] as const,
    queryFn: () => getOrganizationPreferences(organizationId),
    staleTime: 5 * 60_000,
    enabled: organizationId !== '',
  })
}
