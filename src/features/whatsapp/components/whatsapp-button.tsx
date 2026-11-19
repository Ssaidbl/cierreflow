import { MessageCircleIcon, PhoneIcon } from 'lucide-react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { useWhatsAppComposer } from '@/features/whatsapp/components/use-whatsapp-composer'
import { isWhatsAppReady } from '@/features/whatsapp/link'

/**
 * "Enviar WhatsApp" en la ficha de un contacto o de una oportunidad. Si el contacto no tiene un teléfono válido,
 * en su lugar lleva a editarlo para agregarlo.
 */
export function WhatsAppButton({
  organizationId,
  contactId,
  leadId = null,
  phone,
}: {
  organizationId: string
  contactId: string
  /** Oportunidad sobre la que se escribe (ficha de la oportunidad). */
  leadId?: string | null
  phone: string | null
}) {
  const composer = useWhatsAppComposer(organizationId)

  if (!isWhatsAppReady(phone)) {
    return (
      <Button variant="outline" asChild>
        <Link to={`/app/${organizationId}/contactos/${contactId}/editar`}>
          <PhoneIcon aria-hidden="true" />
          Agregar teléfono para WhatsApp
        </Link>
      </Button>
    )
  }

  return (
    <>
      <Button variant="outline" onClick={() => composer.open({ contactId, leadId })}>
        <MessageCircleIcon aria-hidden="true" />
        Enviar WhatsApp
      </Button>
      {composer.sheet}
    </>
  )
}
