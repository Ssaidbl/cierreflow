import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { toast } from 'sonner'

import { activityKeys } from '@/features/activities/hooks'
import {
  moveLeadToStage,
  restoreLead,
  softDeleteLead,
  type Lead,
  type LeadListResult,
  type Stage,
} from '@/features/leads/api'
import { leadErrorMessage } from '@/features/leads/errors'
import { leadKeys } from '@/features/leads/hooks'
import { applyStageChange } from '@/features/leads/rules'

export type MoveLeadInput = { lead: Lead; stage: Stage; lostReason?: string | null }

type CachedLeads = Lead[] | Lead | LeadListResult | null | undefined

function replaceLead(data: CachedLeads, updated: Lead): CachedLeads {
  if (!data) return data
  if (Array.isArray(data)) return data.map((lead) => (lead.id === updated.id ? updated : lead))
  if ('leads' in data) {
    return { ...data, leads: data.leads.map((lead) => (lead.id === updated.id ? updated : lead)) }
  }
  return data.id === updated.id ? updated : data
}

/**
 * Cambio de etapa con actualización optimista: la tarjeta se mueve de inmediato en el tablero, la lista y la
 * ficha. Si la base lo rechaza (permiso, límite del plan, sin conexión…), todo vuelve a como estaba y se avisa.
 */
export function useMoveLead(organizationId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ lead, stage, lostReason }: MoveLeadInput) =>
      moveLeadToStage(organizationId, lead.id, stage.id, lostReason ?? null),
    onMutate: async ({ lead, stage, lostReason }) => {
      const key = leadKeys.all(organizationId)
      await queryClient.cancelQueries({ queryKey: key })
      const snapshot = queryClient.getQueriesData<CachedLeads>({ queryKey: key })
      const updated = applyStageChange(lead, stage, new Date(), lostReason ?? null)
      queryClient.setQueriesData<CachedLeads>({ queryKey: key }, (data) =>
        replaceLead(data, updated),
      )
      return { snapshot }
    },
    onError: (error, { lead }, context) => {
      for (const [key, data] of context?.snapshot ?? ([] as [QueryKey, CachedLeads][])) {
        queryClient.setQueryData(key, data)
      }
      toast.error(`No pudimos mover "${lead.title}". ${leadErrorMessage(error)}`)
    },
    onSuccess: (_, { lead, stage }) => {
      toast.success(`Movimos "${lead.title}" a ${stage.name}.`)
    },
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: leadKeys.all(organizationId) }),
        queryClient.invalidateQueries({
          // También el historial combinado del contacto.
          queryKey: activityKeys.all(organizationId),
        }),
      ])
    },
  })
}

type LeadRef = Pick<Lead, 'id' | 'organization_id' | 'title'>

/** Restaurar desde la papelera (Owner y Admin; la base lo vuelve a verificar). */
export function useRestoreLead(onRestored?: (lead: LeadRef) => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (lead: LeadRef) => restoreLead(lead.organization_id, lead.id),
    onSuccess: async (_, lead) => {
      toast.success(`Restauramos "${lead.title}".`)
      await queryClient.invalidateQueries({ queryKey: leadKeys.all(lead.organization_id) })
      onRestored?.(lead)
    },
    onError: (error) => toast.error(leadErrorMessage(error)),
  })
}

/** Mandar a la papelera (Owner y Admin), con la opción de deshacer desde el aviso. */
export function useDeleteLead(onDeleted?: (lead: LeadRef) => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (lead: LeadRef) => softDeleteLead(lead.organization_id, lead.id),
    onSuccess: async (_, lead) => {
      const undo = async () => {
        try {
          await restoreLead(lead.organization_id, lead.id)
          toast.success(`Restauramos "${lead.title}".`)
        } catch (error) {
          toast.error(leadErrorMessage(error))
        }
        await queryClient.invalidateQueries({ queryKey: leadKeys.all(lead.organization_id) })
      }
      toast.success(`Mandamos "${lead.title}" a la papelera.`, {
        action: { label: 'Deshacer', onClick: () => void undo() },
      })
      await queryClient.invalidateQueries({ queryKey: leadKeys.all(lead.organization_id) })
      onDeleted?.(lead)
    },
    onError: (error) => toast.error(leadErrorMessage(error)),
  })
}
