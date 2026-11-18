import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/** Filas "etiqueta → valor" separadas por líneas finas, para el interior de las tarjetas. */
export function KeyValueList({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn('divide-y divide-border', className)}>{children}</dl>
}

export function KeyValueRow({
  label,
  children,
  className,
  valueClassName,
  valueTestId,
  stacked = false,
}: {
  label: ReactNode
  children: ReactNode
  className?: string
  valueClassName?: string
  valueTestId?: string
  /** Etiqueta arriba y valor abajo, para textos largos (notas). */
  stacked?: boolean
}) {
  return (
    <div
      className={cn(
        'py-2.5 first:pt-0 last:pb-0',
        // Si etiqueta y valor no caben en una línea, el valor baja y se alinea a la derecha.
        stacked ? 'grid gap-1' : 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1',
        className,
      )}
    >
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          'min-w-0 text-sm font-medium break-words',
          !stacked && 'ml-auto text-right',
          valueClassName,
        )}
        data-testid={valueTestId}
      >
        {children}
      </dd>
    </div>
  )
}
