import { useState } from 'react'

import { useReturnFocus } from '@/hooks/use-return-focus'

import {
  WhatsAppComposerSheet,
  type WhatsAppTarget,
} from '@/features/whatsapp/components/whatsapp-composer-sheet'

/** Un solo panel de "Enviar WhatsApp" por pantalla (tablero, seguimientos, fichas). */
export function useWhatsAppComposer(organizationId: string) {
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<WhatsAppTarget>({ contactId: '', leadId: null })
  // Sin SheetTrigger (lo abren varios botones): al cerrar, el foco vuelve al que lo abrió.
  const returnFocus = useReturnFocus()

  return {
    open: (next: WhatsAppTarget) => {
      returnFocus.remember()
      setTarget(next)
      setOpen(true)
    },
    sheet: (
      <WhatsAppComposerSheet
        organizationId={organizationId}
        target={target}
        open={open}
        onOpenChange={setOpen}
        returnFocus={returnFocus}
      />
    ),
  }
}
