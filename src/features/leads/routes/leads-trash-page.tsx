import { ArrowLeftIcon, LockIcon, SearchIcon, Trash2Icon } from 'lucide-react'
import { useId, useState } from 'react'
import { Link } from 'react-router'

import { PageTitle } from '@/components/shared/page-title'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { PaginationNav } from '@/components/shared/pagination-nav'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LEADS_PAGE_SIZE } from '@/features/leads/catalogs'
import { LeadsTable, LeadsTableSkeleton } from '@/features/leads/components/leads-table'
import { useCanManageLeads, useLeadList, usePipeline } from '@/features/leads/hooks'
import { useRestoreLead } from '@/features/leads/mutations'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { useTeamMembers } from '@/features/organizations/team'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { KEEP_WITH_PAYMENTS_NOTE, TRASH_RETENTION_DAYS } from '@/lib/trash'

function TrashList({ organizationId }: { organizationId: string }) {
  const team = useTeamMembers(organizationId)
  const pipeline = usePipeline(organizationId)
  const searchId = useId()
  const [now] = useState(() => new Date())
  const [searchText, setSearchText] = useState('')
  const search = useDebouncedValue(searchText.trim(), 300)
  const [page, setPage] = useState(1)
  const list = useLeadList({ organizationId, search, page, trash: true, now })
  const restore = useRestoreLead()

  if (list.data?.outOfRange && page > 1) setPage(1)

  return (
    <div className="space-y-4">
      <div className="grid max-w-md gap-1.5" role="search" aria-label="Buscar en la papelera">
        <Label htmlFor={searchId} className="text-xs text-muted-foreground">
          Buscar en la papelera
        </Label>
        <div className="relative">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            id={searchId}
            type="search"
            value={searchText}
            onChange={(event) => {
              setSearchText(event.target.value)
              setPage(1)
            }}
            placeholder="Servicio o contacto"
            className="pl-9"
            autoComplete="off"
          />
        </div>
      </div>
      {list.isPending ? (
        <LeadsTableSkeleton />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.total === 0 && !list.data.outOfRange ? (
        <EmptyState
          icon={Trash2Icon}
          title={search ? 'No hay oportunidades con esa búsqueda' : 'La papelera está vacía'}
          description={
            search
              ? 'Revisa cómo lo escribiste.'
              : `Cuando elimines una oportunidad aparecerá aquí, y podrás restaurarla durante ${TRASH_RETENTION_DAYS} días.`
          }
        />
      ) : (
        <>
          <LeadsTable
            organizationId={organizationId}
            leads={list.data.leads}
            stages={pipeline.data?.stages ?? []}
            team={team.data}
            now={now}
            actions={(lead) => (
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" asChild>
                  <Link
                    to={`/app/${organizationId}/oportunidades/${lead.id}`}
                    aria-label={`Ver "${lead.title}"`}
                  >
                    Ver
                  </Link>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(lead)}
                  aria-label={`Restaurar "${lead.title}"`}
                >
                  Restaurar
                </Button>
              </div>
            )}
          />
          <PaginationNav
            page={page}
            pageSize={LEADS_PAGE_SIZE}
            total={list.data.total}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  )
}

/** Papelera de oportunidades: solo Owner y Admin (la RLS no le devuelve nada a un member). */
export function LeadsTrashPage() {
  const { organization } = useCurrentOrganization()
  const canManage = useCanManageLeads()
  const basePath = `/app/${organization.id}/oportunidades`

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <title>{`Papelera de oportunidades · ${organization.name} · CierreFlow`}</title>
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link to={basePath}>
          <ArrowLeftIcon aria-hidden="true" />
          Oportunidades
        </Link>
      </Button>
      <div className="space-y-1">
        <PageTitle>Papelera de oportunidades</PageTitle>
        <p className="text-muted-foreground">
          Las oportunidades eliminadas se guardan aquí. Al restaurarlas vuelven con todo su
          historial.{' '}
          <strong className="font-medium text-foreground">
            Pasados {TRASH_RETENTION_DAYS} días se borran definitivamente
          </strong>
          , junto con sus notas y tareas, y ya no se pueden recuperar. {KEEP_WITH_PAYMENTS_NOTE}
        </p>
      </div>
      {canManage ? (
        <TrashList organizationId={organization.id} />
      ) : (
        <EmptyState
          icon={LockIcon}
          title="Solo el propietario y los administradores ven la papelera"
          description="Si necesitas recuperar una oportunidad, pídeselo a alguno de ellos."
        />
      )}
    </div>
  )
}
