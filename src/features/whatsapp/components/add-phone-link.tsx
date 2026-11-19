import { PhoneIcon } from 'lucide-react'
import type { PointerEventHandler } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/**
 * En lugar de "Enviar WhatsApp" cuando el contacto no tiene un teléfono válido: lleva a editar el contacto para
 * agregarlo. `icon` (tablero, tareas): botón de ícono con un aviso al pasar el mouse o enfocarlo; `label`
 * (donde hay espacio): con texto visible. No se puede arrastrar (va dentro de tarjetas arrastrables).
 */
export function AddPhoneLink({
  organizationId,
  contactId,
  contactName,
  variant = 'icon',
  onPointerDown,
}: {
  organizationId: string
  contactId: string
  contactName: string | null
  variant?: 'icon' | 'label'
  /** El tablero lo usa para que presionar el enlace no arrastre la tarjeta. */
  onPointerDown?: PointerEventHandler<HTMLAnchorElement>
}) {
  const label = `Agregar el teléfono ${contactName ? `de ${contactName}` : 'del contacto'} para WhatsApp`
  const to = `/app/${organizationId}/contactos/${contactId}/editar`

  if (variant === 'label') {
    return (
      <Button variant="outline" size="sm" asChild>
        <Link to={to} draggable={false} aria-label={label} onPointerDown={onPointerDown}>
          <PhoneIcon aria-hidden="true" />
          Agregar el teléfono
        </Link>
      </Button>
    )
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground" asChild>
          <Link to={to} draggable={false} aria-label={label} onPointerDown={onPointerDown}>
            <PhoneIcon aria-hidden="true" />
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent>Agregar teléfono para WhatsApp</TooltipContent>
    </Tooltip>
  )
}
