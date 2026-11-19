import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import {
  createMessageTemplate,
  deleteMessageTemplate,
  updateMessageTemplate,
  type MessageTemplate,
} from '@/features/message-templates/api'
import { messageTemplateErrorMessage } from '@/features/message-templates/errors'
import { messageTemplateKeys } from '@/features/message-templates/hooks'
import type { MessageTemplateValues } from '@/features/message-templates/schemas'

/** Después de cualquier cambio: la lista (también la usan quienes escriben a un cliente) y la bitácora. */
function useRefreshTemplates(organizationId: string) {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: messageTemplateKeys.all(organizationId) }),
      queryClient.invalidateQueries({ queryKey: ['audit', organizationId] }),
    ])
}

export function useCreateMessageTemplate(organizationId: string) {
  const refresh = useRefreshTemplates(organizationId)
  return useMutation({
    mutationFn: (values: MessageTemplateValues) => createMessageTemplate(organizationId, values),
    onSuccess: async (_, values) => {
      toast.success(`Creamos la plantilla "${values.name}".`)
      await refresh()
    },
  })
}

export function useUpdateMessageTemplate(organizationId: string) {
  const refresh = useRefreshTemplates(organizationId)
  return useMutation({
    mutationFn: ({ templateId, values }: { templateId: string; values: MessageTemplateValues }) =>
      updateMessageTemplate(organizationId, templateId, values),
    onSuccess: async (_, { values }) => {
      toast.success(`Guardamos los cambios de "${values.name}".`)
      await refresh()
    },
  })
}

export function useDeleteMessageTemplate(organizationId: string) {
  const refresh = useRefreshTemplates(organizationId)
  return useMutation({
    mutationFn: (template: Pick<MessageTemplate, 'id' | 'name'>) =>
      deleteMessageTemplate(organizationId, template.id),
    onSuccess: async (_, template) => {
      toast.success(`Eliminamos la plantilla "${template.name}".`)
      await refresh()
    },
    // Si ya no existía (otra persona la borró), la lista se pone al día.
    onError: async (error) => {
      toast.error(messageTemplateErrorMessage(error))
      await refresh()
    },
  })
}
