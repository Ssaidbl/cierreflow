import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * Título de página en dos tonos: el nombre en gris carbón y, si hay, la continuación en gris medio
 * ("Contactos · 124 en total"). La continuación va fuera del <h1> para que el nombre accesible del título
 * no cambie con los datos.
 */
export function PageTitle({
  children,
  detail,
  className,
  titleClassName,
}: {
  children: ReactNode
  detail?: ReactNode
  className?: string
  titleClassName?: string
}) {
  return (
    <div className={cn('flex flex-wrap items-baseline gap-x-2.5', className)}>
      <h1
        className={cn(
          'text-2xl font-semibold tracking-tight text-foreground sm:text-3xl',
          titleClassName,
        )}
      >
        {children}
      </h1>
      {detail !== undefined && detail !== null && detail !== false && (
        <p className="text-2xl font-semibold tracking-tight text-muted-foreground sm:text-3xl">
          <span aria-hidden="true">· </span>
          {detail}
        </p>
      )}
    </div>
  )
}
