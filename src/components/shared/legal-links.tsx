import { Link } from 'react-router'

import { cn } from '@/lib/utils'

/**
 * "Términos y condiciones · Aviso de privacidad": portada, pantallas de acceso, pie de la app y pantalla de
 * aceptación de los términos. `newTab` los abre en otra pestaña (dentro de la app y en la aceptación, para no
 * perder lo que se estaba haciendo) y se lo dice al lector de pantalla.
 */
export function LegalLinks({
  newTab = false,
  className,
}: {
  newTab?: boolean
  className?: string
}) {
  const target = newTab ? ({ target: '_blank', rel: 'noopener noreferrer' } as const) : {}
  const hint = newTab ? <span className="sr-only"> (se abre en otra pestaña)</span> : null
  return (
    <nav
      aria-label="Información legal"
      className={cn(
        'flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-muted-foreground',
        className,
      )}
    >
      <Link to="/terminos" className="link" {...target}>
        Términos y condiciones
        {hint}
      </Link>
      <span aria-hidden="true">·</span>
      <Link to="/privacidad" className="link" {...target}>
        Aviso de privacidad
        {hint}
      </Link>
    </nav>
  )
}
