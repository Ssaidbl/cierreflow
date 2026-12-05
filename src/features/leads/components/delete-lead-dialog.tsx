import { Trash2Icon } from 'lucide-react'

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

/** Confirmación antes de mandar una oportunidad a la papelera. Solo se muestra a Owner y Admin. */
export function DeleteLeadDialog({
  title,
  onConfirm,
  disabled,
}: {
  title: string
  onConfirm: () => void
  disabled?: boolean
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive" disabled={disabled}>
          <Trash2Icon aria-hidden="true" />
          Eliminar
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Eliminar "{title}"?</AlertDialogTitle>
          <AlertDialogDescription>
            La oportunidad se va a la papelera y tu equipo deja de verla. Tú o un administrador
            pueden restaurarla desde la papelera durante {TRASH_RETENTION_DAYS} días; después se
            borra definitivamente, junto con sus notas y tareas. {KEEP_WITH_PAYMENTS_NOTE}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            Eliminar oportunidad
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
