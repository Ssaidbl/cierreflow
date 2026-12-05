import { ArrowLeftIcon, LockIcon, SearchIcon, Trash2Icon } from 'lucide-react'
import { useId, useState } from 'react'
import { Link } from 'react-router'

import { PageTitle } from '@/components/shared/page-title'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CONTACTS_PAGE_SIZE } from '@/features/contacts/catalogs'
import { ContactsTable, ContactsTableSkeleton } from '@/features/contacts/components/contacts-table'
import { PaginationNav } from '@/components/shared/pagination-nav'
import { useCanManageContacts, useContactList } from '@/features/contacts/hooks'
import { useTeamMembers } from '@/features/organizations/team'
import { useRestoreContact } from '@/features/contacts/mutations'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { KEEP_WITH_PAYMENTS_NOTE, purgeDateOf, TRASH_RETENTION_DAYS } from '@/lib/trash'

function TrashList({ organizationId }: { organizationId: string }) {
  const team = useTeamMembers(organizationId)
  const searchId = useId()
  const [searchText, setSearchText] = useState('')
  const search = useDebouncedValue(searchText.trim(), 300)
  const [page, setPage] = useState(1)
  const list = useContactList({ organizationId, search, page, trash: true })
  const restore = useRestoreContact()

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
            placeholder="Nombre, correo, teléfono o empresa"
            className="pl-9"
            autoComplete="off"
          />
        </div>
      </div>
      {list.isPending ? (
        <ContactsTableSkeleton />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.total === 0 && !list.data.outOfRange ? (
        <EmptyState
          icon={Trash2Icon}
          title={search ? 'No hay contactos con esa búsqueda' : 'La papelera está vacía'}
          description={
            search
              ? 'Revisa cómo lo escribiste.'
              : `Cuando elimines un contacto aparecerá aquí, y podrás restaurarlo durante ${TRASH_RETENTION_DAYS} días.`
          }
        />
      ) : (
        <>
          <ContactsTable
            organizationId={organizationId}
            contacts={list.data.contacts}
            team={team.data}
            dateLabel="Se borra a partir del"
            dateOf={(contact) =>
              purgeDateOf(contact.deleted_at ?? contact.updated_at).toISOString()
            }
            actions={(contact) => (
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" asChild>
                  <Link
                    to={`/app/${organizationId}/contactos/${contact.id}`}
                    aria-label={`Ver a ${contact.display_name}`}
                  >
                    Ver
                  </Link>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(contact)}
                  aria-label={`Restaurar a ${contact.display_name}`}
                >
                  Restaurar
                </Button>
              </div>
            )}
          />
          <PaginationNav
            page={page}
            pageSize={CONTACTS_PAGE_SIZE}
            total={list.data.total}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  )
}

/** Papelera de contactos: solo Owner y Admin (la RLS no le devuelve nada a un member). */
export function ContactsTrashPage() {
  const { organization } = useCurrentOrganization()
  const canManage = useCanManageContacts()
  const listPath = `/app/${organization.id}/contactos`

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <title>{`Papelera de contactos · ${organization.name} · CierreFlow`}</title>
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link to={listPath}>
          <ArrowLeftIcon aria-hidden="true" />
          Contactos
        </Link>
      </Button>
      <div className="space-y-1">
        <PageTitle>Papelera de contactos</PageTitle>
        <p className="text-muted-foreground">
          Los contactos eliminados se guardan aquí. Al restaurarlos vuelven a la lista con todo su
          historial.{' '}
          <strong className="font-medium text-foreground">
            Pasados {TRASH_RETENTION_DAYS} días se borran definitivamente
          </strong>
          , junto con sus oportunidades, notas y tareas, y ya no se pueden recuperar.{' '}
          {KEEP_WITH_PAYMENTS_NOTE}
        </p>
      </div>
      {canManage ? (
        <TrashList organizationId={organization.id} />
      ) : (
        <EmptyState
          icon={LockIcon}
          title="Solo el propietario y los administradores ven la papelera"
          description="Si necesitas recuperar un contacto, pídeselo a alguno de ellos."
        />
      )}
    </div>
  )
}
