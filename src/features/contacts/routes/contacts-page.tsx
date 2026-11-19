import {
  ContactIcon,
  PlusIcon,
  SearchIcon,
  SearchXIcon,
  Trash2Icon,
  UploadIcon,
  XIcon,
} from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router'

import { formatCount, formatCountOf } from '@/lib/format'
import { PageTitle } from '@/components/shared/page-title'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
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
  CONTACT_SORTS,
  CONTACT_SOURCES,
  CONTACTS_PAGE_SIZE,
  type ContactSort,
  type ContactSource,
} from '@/features/contacts/catalogs'
import { ContactsTable, ContactsTableSkeleton } from '@/features/contacts/components/contacts-table'
import { PaginationNav } from '@/components/shared/pagination-nav'
import { useCanManageContacts, useContactList } from '@/features/contacts/hooks'
import { useTeamMembers } from '@/features/organizations/team'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useListParams } from '@/hooks/use-list-params'

const ALL = 'todos'
const NONE = 'ninguno'

function isSource(value: string | null): value is ContactSource {
  return value !== null && value in CONTACT_SOURCES
}
function isSort(value: string | null): value is ContactSort {
  return value !== null && value in CONTACT_SORTS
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
        <SelectTrigger id={id} className="w-full sm:w-44">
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

export function ContactsPage() {
  const { organization } = useCurrentOrganization()
  const canManage = useCanManageContacts()
  const team = useTeamMembers(organization.id)
  const searchId = useId()
  // Filtros en la URL; el término de búsqueda en el historial del navegador, nunca en la URL (S9-4).
  const { params, q, updateParams } = useListParams()

  const source = params.get('origen')
  const owner = params.get('responsable')
  const sortParam = params.get('orden')
  const sort: ContactSort = isSort(sortParam) ? sortParam : 'recientes'
  const page = Math.max(1, Number.parseInt(params.get('pagina') ?? '1', 10) || 1)

  // La búsqueda se escribe en un campo local y pasa a la URL tras una pausa.
  const [searchText, setSearchText] = useState(q)
  const debouncedSearch = useDebouncedValue(searchText, 300)
  useEffect(() => {
    if (debouncedSearch.trim() !== q) updateParams({ q: debouncedSearch.trim() || null })
    // updateParams cambia en cada render; solo importa el texto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch])

  const sourceFilter: ContactSource | 'none' | undefined =
    source === NONE ? 'none' : isSource(source) ? source : undefined
  const ownerFilter = owner === NONE ? 'none' : owner || undefined

  const list = useContactList({
    organizationId: organization.id,
    search: q,
    source: sourceFilter,
    ownerId: ownerFilter,
    sort,
    page,
  })

  // Si la página ya no existe (p. ej. después de borrar), se vuelve a la primera.
  useEffect(() => {
    if (list.data?.outOfRange && page > 1) updateParams({ pagina: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data?.outOfRange, page])

  const hasFilters = Boolean(q || sourceFilter || ownerFilter)

  function clearFilters() {
    setSearchText('')
    updateParams({ q: null, origen: null, responsable: null })
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <title>{`Contactos · ${organization.name} · CierreFlow`}</title>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <PageTitle
            detail={
              list.data && !list.data.outOfRange
                ? hasFilters
                  ? formatCountOf(list.data.total, 'encontrado', 'encontrados')
                  : `${formatCount(list.data.total)} en total`
                : undefined
            }
          >
            Contactos
          </PageTitle>
          <p className="text-muted-foreground">
            Las personas y empresas con las que tu negocio tiene trato.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <Button variant="outline" asChild>
              <Link to={`/app/${organization.id}/contactos/papelera`}>
                <Trash2Icon aria-hidden="true" />
                Papelera
              </Link>
            </Button>
          )}
          {canManage && (
            <Button variant="outline" asChild>
              <Link to={`/app/${organization.id}/contactos/importar`}>
                <UploadIcon aria-hidden="true" />
                Importar
              </Link>
            </Button>
          )}
          <Button asChild>
            <Link to={`/app/${organization.id}/contactos/nuevo`}>
              <PlusIcon aria-hidden="true" />
              Nuevo contacto
            </Link>
          </Button>
        </div>
      </div>

      <div
        role="search"
        className="flex flex-col gap-3 lg:flex-row lg:items-end"
        aria-label="Buscar y filtrar contactos"
      >
        <div className="grid flex-1 gap-1.5">
          <Label htmlFor={searchId} className="text-xs text-muted-foreground">
            Buscar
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
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Nombre, correo, teléfono o empresa"
              className="pl-9"
              autoComplete="off"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:flex">
          <FilterSelect
            label="Origen"
            value={source === NONE || isSource(source) ? source : ALL}
            onChange={(value) => updateParams({ origen: value === ALL ? null : value })}
            options={[
              { value: ALL, label: 'Todos' },
              ...Object.entries(CONTACT_SOURCES).map(([value, label]) => ({ value, label })),
              { value: NONE, label: 'Sin especificar' },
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
            label="Ordenar por"
            value={sort}
            onChange={(value) => updateParams({ orden: value === 'recientes' ? null : value })}
            options={Object.entries(CONTACT_SORTS).map(([value, label]) => ({ value, label }))}
          />
        </div>
        {hasFilters && (
          <Button variant="ghost" onClick={clearFilters} className="self-start lg:self-end">
            <XIcon aria-hidden="true" />
            Limpiar filtros
          </Button>
        )}
      </div>

      {list.isPending ? (
        <ContactsTableSkeleton />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.total === 0 && !list.data.outOfRange ? (
        hasFilters ? (
          <EmptyState
            icon={SearchXIcon}
            title="No encontramos contactos con esa búsqueda"
            description="Revisa cómo lo escribiste o quita algún filtro."
            action={
              <Button variant="outline" onClick={clearFilters}>
                Limpiar filtros
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={ContactIcon}
            scene="vacio-clientes"
            title="Todavía no tienes contactos"
            description="Agrega a tus clientes y prospectos para tener sus datos a la mano y anotar cada llamada o visita."
            action={
              <div className="flex flex-col items-center gap-2 sm:flex-row">
                <Button asChild>
                  <Link to={`/app/${organization.id}/contactos/nuevo`}>
                    <PlusIcon aria-hidden="true" />
                    Agregar tu primer contacto
                  </Link>
                </Button>
                {canManage && (
                  <Button variant="outline" asChild>
                    <Link to={`/app/${organization.id}/contactos/importar`}>
                      <UploadIcon aria-hidden="true" />
                      Importar desde Excel o CSV
                    </Link>
                  </Button>
                )}
              </div>
            }
          />
        )
      ) : (
        <div className="space-y-4" aria-busy={list.isFetching}>
          <ContactsTable
            organizationId={organization.id}
            contacts={list.data.contacts}
            team={team.data}
          />
          <PaginationNav
            page={page}
            pageSize={CONTACTS_PAGE_SIZE}
            total={list.data.total}
            onPageChange={(next) => updateParams({ pagina: String(next) }, false)}
          />
        </div>
      )}
    </div>
  )
}
