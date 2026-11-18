import { TriangleAlertIcon } from 'lucide-react'
import { Link } from 'react-router'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import type { DuplicateMatch } from '@/features/contacts/api'

const REASONS: Record<DuplicateMatch['reason'], string> = {
  email: 'con el mismo correo',
  phone: 'con el mismo teléfono',
  name: 'con el mismo nombre',
}

/**
 * Aviso de posible duplicado antes de guardar. Correo o teléfono repetidos bloquean el guardado (la base
 * lo impediría de todos modos); un nombre repetido solo avisa, porque puede ser otra persona.
 */
export function DuplicateAlert({
  organizationId,
  matches,
}: {
  organizationId: string
  matches: DuplicateMatch[]
}) {
  if (matches.length === 0) return null
  const blocking = matches.some((match) => match.reason !== 'name')

  return (
    <Alert variant={blocking ? 'destructive' : 'default'} role="status" aria-live="polite">
      <TriangleAlertIcon aria-hidden="true" />
      <AlertTitle>
        {blocking ? 'Este contacto ya existe' : 'Parece que este contacto ya existe'}
      </AlertTitle>
      <AlertDescription>
        <ul className="space-y-1">
          {matches.map((match) => (
            <li key={match.id}>
              Ya tienes a{' '}
              <Link
                to={`/app/${organizationId}/contactos/${match.id}`}
                className="font-medium text-foreground underline underline-offset-4"
              >
                {match.display_name}
              </Link>{' '}
              {REASONS[match.reason]}.
            </li>
          ))}
        </ul>
        <p className="mt-2">
          {blocking
            ? 'Abre ese contacto para actualizarlo, o cambia el correo o el teléfono.'
            : 'Si es otra persona, puedes guardar de todos modos.'}
        </p>
      </AlertDescription>
    </Alert>
  )
}
