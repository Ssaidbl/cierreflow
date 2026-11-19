import { keepPreviousData, useQuery } from '@tanstack/react-query'

import {
  getContactOption,
  getDefaultPipeline,
  getFollowUpDefaultDays,
  getLead,
  listBoardLeads,
  listContactLeads,
  listLeads,
  searchContactOptions,
  type LeadListParams,
} from '@/features/leads/api'
import { BOARD_CLOSED_DAYS } from '@/features/leads/catalogs'
import { useIsOwnerOrAdmin } from '@/features/organizations/hooks'

export const leadKeys = {
  all: (organizationId: string) => ['leads', organizationId] as const,
  boards: (organizationId: string) => ['leads', organizationId, 'board'] as const,
  board: (organizationId: string, pipelineId: string, closedSince: string) =>
    ['leads', organizationId, 'board', pipelineId, closedSince] as const,
  list: (params: LeadListParams) =>
    [
      'leads',
      params.organizationId,
      'list',
      { ...params, now: params.now?.toISOString() },
    ] as const,
  detail: (organizationId: string, leadId: string) =>
    ['leads', organizationId, 'detail', leadId] as const,
  byContact: (organizationId: string, contactId: string) =>
    ['leads', organizationId, 'contact', contactId] as const,
}

export const pipelineKey = (organizationId: string) => ['pipeline', organizationId] as const

export function usePipeline(organizationId: string) {
  return useQuery({
    queryKey: pipelineKey(organizationId),
    queryFn: () => getDefaultPipeline(organizationId),
    staleTime: 60_000,
  })
}

/** Inicio del día (UTC) de hace BOARD_CLOSED_DAYS días: estable durante el día para no recargar de más. */
function closedSinceDate(now = new Date()): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - BOARD_CLOSED_DAYS),
  )
}

export function useBoardLeads(organizationId: string, pipelineId: string | undefined) {
  const closedSince = closedSinceDate()
  return useQuery({
    queryKey: leadKeys.board(organizationId, pipelineId ?? '', closedSince.toISOString()),
    queryFn: () => listBoardLeads(organizationId, pipelineId ?? '', closedSince),
    enabled: Boolean(pipelineId),
  })
}

export function useLeadList(params: LeadListParams) {
  return useQuery({
    queryKey: leadKeys.list(params),
    queryFn: () => listLeads(params),
    placeholderData: keepPreviousData,
  })
}

export function useLead(organizationId: string, leadId: string, enabled = true) {
  return useQuery({
    queryKey: leadKeys.detail(organizationId, leadId),
    queryFn: () => getLead(organizationId, leadId),
    enabled,
  })
}

export function useContactLeads(organizationId: string, contactId: string, enabled = true) {
  return useQuery({
    queryKey: leadKeys.byContact(organizationId, contactId),
    queryFn: () => listContactLeads(organizationId, contactId),
    enabled,
  })
}

export function useContactOptions(organizationId: string, search: string, enabled: boolean) {
  return useQuery({
    // Bajo 'contacts' para que crear o editar un contacto refresque las opciones.
    queryKey: ['contacts', organizationId, 'options', search] as const,
    queryFn: () => searchContactOptions(organizationId, search),
    enabled,
    placeholderData: keepPreviousData,
  })
}

export function useContactOption(organizationId: string, contactId: string) {
  return useQuery({
    queryKey: ['contacts', organizationId, 'option', contactId] as const,
    queryFn: () => getContactOption(organizationId, contactId),
    enabled: contactId !== '',
  })
}

export function useFollowUpDefaultDays(organizationId: string) {
  return useQuery({
    queryKey: ['organization-settings', organizationId, 'follow-up-days'] as const,
    queryFn: () => getFollowUpDefaultDays(organizationId),
    staleTime: 5 * 60_000,
  })
}

/** Owner y Admin borran oportunidades, ven la papelera y restauran (la base lo vuelve a verificar). */
export function useCanManageLeads(): boolean {
  return useIsOwnerOrAdmin()
}
