import { DownloadIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import {
  exportProgressText,
  type ExportJob,
  type ExportJobId,
} from '@/features/data-export/catalogs'
import { cn } from '@/lib/utils'

/**
 * Botón de descarga con el avance escrito en el propio botón ("Preparando… 400 de 1,250"). Mientras corre una
 * descarga, los demás botones se desactivan; el activo conserva el foco (aria-disabled en lugar de disabled, para
 * que quien navega con teclado no lo pierda) y no hace nada si se vuelve a pulsar.
 */
export function ExportButton({
  id,
  job,
  onStart,
  hiddenLabel,
  variant,
  className,
  children,
}: {
  id: ExportJobId
  job: ExportJob | null
  onStart: (id: ExportJobId) => void
  /** Texto solo para lectores de pantalla que distingue botones con el mismo texto visible. */
  hiddenLabel?: string
  variant?: ComponentProps<typeof Button>['variant']
  className?: string
  children: ReactNode
}) {
  const active = job?.id === id
  return (
    <Button
      type="button"
      variant={variant}
      className={cn('w-full sm:w-auto', className)}
      disabled={job !== null && !active}
      aria-disabled={active || undefined}
      aria-busy={active || undefined}
      onClick={() => {
        if (!active) onStart(id)
      }}
    >
      {active && job ? (
        <>
          <Spinner aria-hidden="true" />
          <span className="tabular-nums">{exportProgressText(job)}</span>
        </>
      ) : (
        <>
          <DownloadIcon aria-hidden="true" />
          <span>
            {children}
            {hiddenLabel && <span className="sr-only"> {hiddenLabel}</span>}
          </span>
        </>
      )}
    </Button>
  )
}
