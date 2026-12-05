import { Trash2Icon } from 'lucide-react'
import type { ReactNode } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { KEEP_WITH_PAYMENTS_NOTE, TRASH_RETENTION_DAYS } from '@/lib/trash'

/**
 * Confirmación antes de mandar un contacto a la papelera. Solo se muestra a Owner y Admin.
 * Si tiene oportunidades abiertas explica por qué no se puede (la base lo impide de todos modos:
 * trigger prevent_contact_delete_with_active_leads).
 */
export function DeleteContactDialog({
  name,
  onConfirm,
  disabled,
  activeLeads = 0,
  trigger,
}: {
  name: string
  onConfirm: () => void
  disabled?: boolean
  activeLeads?: number
  trigger?: ReactNode
}) {
  const blocked = activeLeads > 0
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        {trigger ?? (
          <Button variant="destructive" disabled={disabled}>
            <Trash2Icon aria-hidden="true" />
            Eliminar
          </Button>
        )}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {blocked ? `No se puede eliminar a ${name}` : `¿Eliminar a ${name}?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {blocked
              ? activeLeads === 1
                ? 'Este contacto tiene 1 oportunidad abierta. Ciérrala (como ganada o perdida) o elimínala antes de eliminar el contacto.'
                : `Este contacto tiene ${activeLeads} oportunidades abiertas. Ciérralas (como ganadas o perdidas) o elimínalas antes de eliminar el contacto.`
              : `El contacto se va a la papelera y tu equipo deja de verlo. Tú o un administrador pueden restaurarlo desde la papelera durante ${TRASH_RETENTION_DAYS} días; después se borra definitivamente, junto con sus oportunidades, notas y tareas. ${KEEP_WITH_PAYMENTS_NOTE}`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          {blocked ? (
            <AlertDialogCancel>Entendido</AlertDialogCancel>
          ) : (
            <>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={onConfirm}>
                Eliminar contacto
              </AlertDialogAction>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
