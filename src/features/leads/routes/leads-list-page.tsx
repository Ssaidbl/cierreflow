import { BriefcaseIcon, PlusIcon, SearchIcon, SearchXIcon, XIcon } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { PaginationNav } from '@/components/shared/pagination-nav'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  FOLLOW_UP_FILTERS,
  LEAD_SORTS,
  LEADS_PAGE_SIZE,
  type FollowUpFilter,
  type LeadSort,
} from '@/features/leads/catalogs'
import { LeadsHeader } from '@/features/leads/components/leads-header'
import { LeadsTable, LeadsTableSkeleton } from '@/features/leads/components/leads-table'
import { useLeadList, usePipeline } from '@/features/leads/hooks'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { useTeamMembers } from '@/features/organizations/team'
import { useDebouncedValue } from '@/hooks/use-debounced-value'

const ALL = 'todos'
const NONE = 'ninguno'

function isSort(value: string | null): value is LeadSort {
  return value !== null && value in LEAD_SORTS
}
function isFollowUp(value: string | null): value is FollowUpFilter {
  return value !== null && value in FOLLOW_UP_FILTERS
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
}) {
  const id = useId()
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full lg:w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export function LeadsListPage() {
  const { organization } = useCurrentOrganization()
  const pipeline = usePipeline(organization.id)
  const team = useTeamMembers(organization.id)
  const searchId = useId()
  const [params, setParams] = useSearchParams()
  // "Ahora" fijo mientras se ve la página: los filtros de seguimiento no cambian la consulta en cada render.
  const [now] = useState(() => new Date())

  // El estado del listado vive en la URL: se puede compartir, recargar y volver con "atrás".
  const q = params.get('q') ?? ''
  const stageParam = params.get('etapa')
  const owner = params.get('responsable')
  const followUpParam = params.get('seguimiento')
  const sortParam = params.get('orden')
  const sort: LeadSort = isSort(sortParam) ? sortParam : 'seguimiento'
  const followUp = isFollowUp(followUpParam) ? followUpParam : undefined
  const stages = pipeline.data?.stages ?? []
  const stageId = stages.some((stage) => stage.id === stageParam)
    ? (stageParam ?? undefined)
    : undefined
  const page = Math.max(1, Number.parseInt(params.get('pagina') ?? '1', 10) || 1)

  function updateParams(changes: Record<string, string | null>, resetPage = true) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        for (const [key, value] of Object.entries(changes)) {
          if (value === null || value === '') next.delete(key)
          else next.set(key, value)
        }
        if (resetPage) next.delete('pagina')
        return next
      },
      { replace: true },
    )
  }

  const [searchText, setSearchText] = useState(q)
  const debouncedSearch = useDebouncedValue(searchText, 300)
  useEffect(() => {
    if (debouncedSearch.trim() !== q) updateParams({ q: debouncedSearch.trim() || null })
    // updateParams cambia en cada render; solo importa el texto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch])

  const ownerFilter = owner === NONE ? 'none' : owner || undefined
  const list = useLeadList({
    organizationId: organization.id,
    search: q,
    stageId,
    ownerId: ownerFilter,
    followUp,
    sort,
    page,
    now,
  })

  useEffect(() => {
    if (list.data?.outOfRange && page > 1) updateParams({ pagina: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data?.outOfRange, page])

  const hasFilters = Boolean(q || stageId || ownerFilter || followUp)

  function clearFilters() {
    setSearchText('')
    updateParams({ q: null, etapa: null, responsable: null, seguimiento: null })
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <title>{`Lista de oportunidades · ${organization.name} · CierreFlow`}</title>
      <LeadsHeader organizationId={organization.id} view="lista" />

      <div
        role="search"
        className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end"
        aria-label="Buscar y filtrar oportunidades"
      >
        <div className="grid flex-1 gap-1.5 lg:min-w-64">
          <Label htmlFor={searchId} className="text-xs text-muted-foreground">
            Buscar
          </Label>
          <div className="relative">
            <SearchIcon
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id={searchId}
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Servicio o contacto"
              className="pl-8"
              autoComplete="off"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex">
          <FilterSelect
            label="Etapa"
            value={stageId ?? ALL}
            onChange={(value) => updateParams({ etapa: value === ALL ? null : value })}
            options={[
              { value: ALL, label: 'Todas' },
              ...stages.map((stage) => ({ value: stage.id, label: stage.name })),
            ]}
          />
          <FilterSelect
            label="Responsable"
            value={owner ?? ALL}
            onChange={(value) => updateParams({ responsable: value === ALL ? null : value })}
            options={[
              { value: ALL, label: 'Todos' },
              ...(team.data ?? []).map((member) => ({
                value: member.userId,
                label: member.fullName ?? member.email,
              })),
              { value: NONE, label: 'Sin responsable' },
            ]}
          />
          <FilterSelect
            label="Seguimiento"
            value={followUp ?? ALL}
            onChange={(value) => updateParams({ seguimiento: value === ALL ? null : value })}
            options={[
              { value: ALL, label: 'Todos' },
              ...Object.entries(FOLLOW_UP_FILTERS).map(([value, label]) => ({ value, label })),
            ]}
          />
          <FilterSelect
            label="Ordenar por"
            value={sort}
            onChange={(value) => updateParams({ orden: value === 'seguimiento' ? null : value })}
            options={Object.entries(LEAD_SORTS).map(([value, label]) => ({ value, label }))}
          />
        </div>
        {hasFilters && (
          <Button variant="ghost" onClick={clearFilters} className="self-start lg:self-end">
            <XIcon aria-hidden="true" />
            Limpiar filtros
          </Button>
        )}
      </div>

      {list.isPending || pipeline.isPending ? (
        <LeadsTableSkeleton />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.total === 0 && !list.data.outOfRange ? (
        hasFilters ? (
          <EmptyState
            icon={SearchXIcon}
            title="No encontramos oportunidades con esa búsqueda"
            description="Revisa cómo lo escribiste o quita algún filtro."
            action={
              <Button variant="outline" onClick={clearFilters}>
                Limpiar filtros
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={BriefcaseIcon}
            title="Todavía no tienes oportunidades"
            description="Registra cada cliente que pide una cotización o muestra interés, y dale seguimiento hasta cerrar la venta."
            action={
              <Button asChild>
                <Link to={`/app/${organization.id}/oportunidades/nueva`}>
                  <PlusIcon aria-hidden="true" />
                  Crear tu primera oportunidad
                </Link>
              </Button>
            }
          />
        )
      ) : (
        <div className="space-y-4" aria-busy={list.isFetching}>
          <LeadsTable
            organizationId={organization.id}
            leads={list.data.leads}
            stages={stages}
            team={team.data}
            now={now}
          />
          <PaginationNav
            page={page}
            pageSize={LEADS_PAGE_SIZE}
            total={list.data.total}
            onPageChange={(next) => updateParams({ pagina: String(next) }, false)}
          />
        </div>
      )}
    </div>
  )
}
