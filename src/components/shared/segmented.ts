import { cn } from '@/lib/utils'

/** Selector segmentado (vistas, periodos, secciones): contenedor y cada opción. */
export const segmentedGroupClass = 'inline-flex rounded-lg border bg-muted/60 p-1'

export function segmentedItemClass(active: boolean) {
  return cn(
    'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
    active && 'bg-card text-foreground shadow-selected [&_svg]:text-sky-ink',
  )
}
