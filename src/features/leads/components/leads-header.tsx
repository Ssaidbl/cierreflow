import { KanbanIcon, ListIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { useCanManageLeads } from '@/features/leads/hooks'
import { cn } from '@/lib/utils'

/** Título, acciones y cambio de vista (tablero o lista) de Oportunidades. */
export function LeadsHeader({
  organizationId,
  view,
}: {
  organizationId: string
  view: 'tablero' | 'lista'
}) {
  const canManage = useCanManageLeads()
  const base = `/app/${organizationId}/oportunidades`
  const views = [
    { key: 'tablero', label: 'Tablero', to: base, icon: KanbanIcon },
    { key: 'lista', label: 'Lista', to: `${base}/lista`, icon: ListIcon },
  ] as const

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Oportunidades</h1>
          <p className="text-muted-foreground">
            Cada posible venta y en qué etapa va. Los montos son sin IVA.
          </p>
        </div>
        <div className="flex gap-2">
          {canManage && (
            <Button variant="outline" asChild>
              <Link to={`${base}/papelera`}>
                <Trash2Icon aria-hidden="true" />
                Papelera
              </Link>
            </Button>
          )}
          <Button asChild>
            <Link to={`${base}/nueva`}>
              <PlusIcon aria-hidden="true" />
              Nueva oportunidad
            </Link>
          </Button>
        </div>
      </div>
      <nav
        aria-label="Vista de oportunidades"
        className="inline-flex rounded-lg border bg-muted/40 p-1"
      >
        {views.map(({ key, label, to, icon: Icon }) => (
          <Link
            key={key}
            to={to}
            aria-current={view === key ? 'page' : undefined}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
              view === key && 'bg-background text-foreground shadow-xs',
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </Link>
        ))}
      </nav>
    </div>
  )
}
