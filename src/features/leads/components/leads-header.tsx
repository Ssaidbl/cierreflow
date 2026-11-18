import { KanbanIcon, ListIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { segmentedGroupClass, segmentedItemClass } from '@/components/shared/segmented'
import { PageTitle } from '@/components/shared/page-title'
import { Button } from '@/components/ui/button'
import { useCanManageLeads } from '@/features/leads/hooks'

/** Título, acciones y cambio de vista (tablero o lista) de Oportunidades. */
export function LeadsHeader({
  organizationId,
  view,
  detail,
}: {
  organizationId: string
  view: 'tablero' | 'lista'
  /** Continuación del título en gris medio (p. ej. "18 activas"). */
  detail?: ReactNode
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
          <PageTitle detail={detail}>Oportunidades</PageTitle>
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
      <nav aria-label="Vista de oportunidades" className={segmentedGroupClass}>
        {views.map(({ key, label, to, icon: Icon }) => (
          <Link
            key={key}
            to={to}
            aria-current={view === key ? 'page' : undefined}
            className={segmentedItemClass(view === key)}
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </Link>
        ))}
      </nav>
    </div>
  )
}
