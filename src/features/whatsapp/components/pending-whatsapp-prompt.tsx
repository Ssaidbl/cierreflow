import { useState } from 'react'

import { Sheet, SheetContent } from '@/components/ui/sheet'
import { useAuth } from '@/features/auth/use-auth'
import { WhatsAppFollowThrough } from '@/features/whatsapp/components/whatsapp-follow-through'
import {
  dismissPendingWhatsApp,
  usePendingWhatsApp,
  type PendingWhatsApp,
} from '@/features/whatsapp/pending'
import { useIsMobile } from '@/hooks/use-mobile'
import { useReturnFocus } from '@/hooks/use-return-focus'
import { cn } from '@/lib/utils'

/**
 * "¿Enviaste el mensaje?" cuando la persona abrió WhatsApp y no respondió: por ejemplo, porque en el celular
 * WhatsApp cerró o recargó la pestaña. Va en OrganizationLayout, así que aparece en cualquier pantalla del
 * negocio. No se muestra mientras el panel de "Enviar WhatsApp" está abierto (ese hace la misma pregunta).
 */
export function PendingWhatsAppPrompt({ organizationId }: { organizationId: string }) {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  const isMobile = useIsMobile()
  // Aparece sola: al cerrarla, el foco vuelve a donde estaba (o al título de la pantalla), no a <body>.
  const returnFocus = useReturnFocus()
  const pending = usePendingWhatsApp(userId, organizationId)
  // Al registrar el mensaje se borra el pendiente: este se conserva para el paso del próximo seguimiento.
  const [pinned, setPinned] = useState<PendingWhatsApp | null>(null)
  const eligible =
    userId !== '' && pending.record !== null && !pending.composerOpen && !pending.isDismissed
  const shown = pinned ?? (eligible ? pending.record : null)

  function close() {
    if (shown) dismissPendingWhatsApp(shown.id)
    setPinned(null)
  }

  return (
    <Sheet
      open={shown !== null}
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <SheetContent
        side={isMobile ? 'bottom' : 'right'}
        className={cn(
          'overflow-y-auto',
          isMobile ? 'max-h-[92svh] rounded-t-xl' : 'w-full sm:max-w-md',
        )}
        onOpenAutoFocus={returnFocus.onOpenAutoFocus}
        onCloseAutoFocus={returnFocus.onCloseAutoFocus}
      >
        {shown && (
          <WhatsAppFollowThrough
            key={shown.id}
            organizationId={organizationId}
            userId={userId}
            record={shown}
            onRecorded={() => setPinned(shown)}
            onClose={close}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}
