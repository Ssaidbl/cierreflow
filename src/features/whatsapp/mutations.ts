import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { createActivity, type ActivityTarget } from '@/features/activities/api'
import type { WhatsAppLinkMetadata } from '@/features/activities/catalogs'
import { activityKeys } from '@/features/activities/hooks'
import { updateLead } from '@/features/leads/api'
import { leadKeys } from '@/features/leads/hooks'
import { createTask, type TaskTarget } from '@/features/tasks/api'
import { taskKeys } from '@/features/tasks/hooks'
import type { PendingWhatsApp } from '@/features/whatsapp/pending'
import { formatDateTime } from '@/lib/format'

// Después de abrir WhatsApp: la persona confirma que envió el mensaje (se registra en el historial) y elige el
// próximo seguimiento. Todo con supabase-js y la sesión del usuario; la RLS y los checks de la base deciden.

/** El registro va en la oportunidad si se escribió sobre una; si no, en el contacto. */
export function whatsAppActivityTarget(record: PendingWhatsApp): ActivityTarget {
  return record.leadId
    ? { kind: 'lead', id: record.leadId }
    : { kind: 'contact', id: record.contactId }
}

export function whatsAppMetadata(record: PendingWhatsApp): WhatsAppLinkMetadata {
  return record.templateName
    ? { via: 'wa_link', template_name: record.templateName }
    : { via: 'wa_link' }
}

export const followUpTaskTitle = (firstName: string) =>
  `Dar seguimiento por WhatsApp a ${firstName.trim() || 'tu cliente'}`

/**
 * Dónde queda el próximo seguimiento: en la oportunidad activa (su "próximo seguimiento"); si no hay oportunidad
 * o ya está cerrada, en una tarea para quien envió el mensaje (ligada a la oportunidad o al contacto).
 */
export function followUpGoesToLead(record: PendingWhatsApp): boolean {
  return record.leadId !== null && record.leadActive
}

export function useRecordWhatsAppMessage(organizationId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (record: PendingWhatsApp) =>
      createActivity(organizationId, whatsAppActivityTarget(record), {
        type: 'whatsapp',
        body: record.text,
        metadata: whatsAppMetadata(record),
      }),
    onSuccess: async () => {
      toast.success('Registramos el mensaje de WhatsApp.')
      // Todo el negocio: el registro de una oportunidad también aparece en la ficha de su contacto.
      await queryClient.invalidateQueries({ queryKey: activityKeys.all(organizationId) })
    },
  })
}

export function useScheduleWhatsAppFollowUp(organizationId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({
      record,
      dueAt,
      userId,
      requestId,
    }: {
      record: PendingWhatsApp
      dueAt: Date
      userId: string
      requestId: string
    }) => {
      if (followUpGoesToLead(record) && record.leadId) {
        await updateLead(organizationId, record.leadId, {
          next_follow_up_at: dueAt.toISOString(),
        })
        return
      }
      const target: TaskTarget = record.leadId
        ? { kind: 'lead', id: record.leadId }
        : { kind: 'contact', id: record.contactId }
      await createTask(
        organizationId,
        {
          title: followUpTaskTitle(record.contactFirstName),
          description: null,
          due_at: dueAt.toISOString(),
          priority: 'normal',
          assignee_ids: [userId],
        },
        target,
        requestId,
      )
    },
    onSuccess: async (_, { record, dueAt }) => {
      // "10:00 a.m." ya termina en punto: no se agrega otro.
      const when = formatDateTime(dueAt)
      toast.success(
        `Programamos el próximo seguimiento para ${when}${when.endsWith('.') ? '' : '.'}`,
      )
      await queryClient.invalidateQueries({
        queryKey: followUpGoesToLead(record)
          ? leadKeys.all(organizationId)
          : taskKeys.all(organizationId),
      })
    },
  })
}
