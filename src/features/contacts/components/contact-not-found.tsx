import { SearchXIcon } from 'lucide-react'
import { Link } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { Button } from '@/components/ui/button'

/** El contacto no existe, es de otro negocio o está en la papelera (y quien mira no puede verla). */
export function ContactNotFound({ organizationId }: { organizationId: string }) {
  return (
    <div className="mx-auto max-w-3xl">
      <EmptyState
        icon={SearchXIcon}
        title="No encontramos este contacto"
        description="Puede que lo hayan eliminado o que el enlace esté incompleto."
        action={
          <Button variant="outline" asChild>
            <Link to={`/app/${organizationId}/contactos`}>Ver todos los contactos</Link>
          </Button>
        }
      />
    </div>
  )
}
