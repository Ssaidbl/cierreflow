import { useId, useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'

/** Al marcar una oportunidad como perdida se puede anotar por qué (opcional). */
export function LostReasonDialog({
  open,
  leadTitle,
  stageName,
  onConfirm,
  onCancel,
}: {
  open: boolean
  leadTitle: string
  stageName: string
  onConfirm: (reason: string | null) => void
  onCancel: () => void
}) {
  const id = useId()
  const [reason, setReason] = useState('')

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setReason('')
          onCancel()
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            ¿Mover "{leadTitle}" a {stageName}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            La oportunidad se cierra como perdida. Si quieres, anota por qué: te servirá para
            mejorar tus ventas.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <Field>
          <FieldLabel htmlFor={id}>Motivo (opcional)</FieldLabel>
          <Textarea
            id={id}
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Por ejemplo: eligió otro taller por precio"
            aria-describedby={`${id}-description`}
          />
          <FieldDescription id={`${id}-description`}>Hasta 500 caracteres.</FieldDescription>
        </Field>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              onConfirm(reason.trim() || null)
              setReason('')
            }}
          >
            Marcar como perdida
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
