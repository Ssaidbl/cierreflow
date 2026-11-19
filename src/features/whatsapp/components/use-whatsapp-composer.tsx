import { useState } from 'react'

import {
  WhatsAppComposerSheet,
  type WhatsAppTarget,
} from '@/features/whatsapp/components/whatsapp-composer-sheet'

/** Un solo panel de "Enviar WhatsApp" por pantalla (tablero, seguimientos, fichas). */
export function useWhatsAppComposer(organizationId: string) {
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<WhatsAppTarget>({ contactId: '', leadId: null })

  return {
    open: (next: WhatsAppTarget) => {
      setTarget(next)
      setOpen(true)
    },
    sheet: (
      <WhatsAppComposerSheet
        organizationId={organizationId}
        target={target}
        open={open}
        onOpenChange={setOpen}
      />
    ),
  }
}
