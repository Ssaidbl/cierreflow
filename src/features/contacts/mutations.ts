import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { restoreContact, softDeleteContact, type Contact } from '@/features/contacts/api'
import { contactErrorMessage } from '@/features/contacts/errors'
import { contactKeys } from '@/features/contacts/hooks'

type ContactRef = Pick<Contact, 'id' | 'organization_id' | 'display_name'>

/** Restaurar desde la papelera (Owner y Admin; la base lo vuelve a verificar). */
export function useRestoreContact(onRestored?: (contact: ContactRef) => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (contact: ContactRef) => restoreContact(contact.organization_id, contact.id),
    onSuccess: async (_, contact) => {
      toast.success(`Restauramos a ${contact.display_name}.`)
      await queryClient.invalidateQueries({ queryKey: contactKeys.all(contact.organization_id) })
      onRestored?.(contact)
    },
    onError: (error) => toast.error(contactErrorMessage(error, 'restore')),
  })
}

/** Mandar a la papelera (Owner y Admin), con la opción de deshacer desde el aviso. */
export function useDeleteContact(onDeleted?: (contact: ContactRef) => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (contact: ContactRef) => softDeleteContact(contact.organization_id, contact.id),
    onSuccess: async (_, contact) => {
      // "Deshacer" no depende de la página: la ficha ya navegó al listado cuando se hace clic.
      const undo = async () => {
        try {
          await restoreContact(contact.organization_id, contact.id)
          toast.success(`Restauramos a ${contact.display_name}.`)
        } catch (error) {
          toast.error(contactErrorMessage(error, 'restore'))
        }
        await queryClient.invalidateQueries({ queryKey: contactKeys.all(contact.organization_id) })
      }
      toast.success(`Mandamos a ${contact.display_name} a la papelera.`, {
        action: { label: 'Deshacer', onClick: () => void undo() },
      })
      await queryClient.invalidateQueries({ queryKey: contactKeys.all(contact.organization_id) })
      onDeleted?.(contact)
    },
    onError: (error) => toast.error(contactErrorMessage(error)),
  })
}
