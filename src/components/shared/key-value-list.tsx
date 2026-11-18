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
}: {
  label: ReactNode
  children: ReactNode
  className?: string
  valueClassName?: string
  valueTestId?: string
}) {
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0',
        className,
      )}
    >
      <dt className="min-w-0 text-sm text-muted-foreground">{label}</dt>
      <dd
        className={cn('min-w-0 text-right text-sm font-medium break-words', valueClassName)}
        data-testid={valueTestId}
      >
        {children}
      </dd>
    </div>
  )
}
