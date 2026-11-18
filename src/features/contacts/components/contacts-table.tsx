import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { Contact } from '@/features/contacts/api'
import type { TeamMember } from '@/features/organizations/team'
import { memberLabel } from '@/features/organizations/team'
import { CONTACT_SOURCES } from '@/features/contacts/catalogs'
import { formatDate } from '@/lib/format'
import { formatPhone } from '@/lib/phone'

/**
 * Tabla de contactos. En el celular se ocultan columnas y el correo y el teléfono se muestran
 * debajo del nombre, para que no haya desplazamiento horizontal.
 */
export function ContactsTable({
  organizationId,
  contacts,
  team,
  dateLabel = 'Agregado',
  dateOf = (contact) => contact.created_at,
  actions,
}: {
  organizationId: string
  contacts: Contact[]
  team: TeamMember[] | undefined
  dateLabel?: string
  dateOf?: (contact: Contact) => string
  /** Columna extra al final (p. ej. "Restaurar" en la papelera). */
  actions?: (contact: Contact) => ReactNode
}) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Nombre</TableHead>
            <TableHead className="hidden md:table-cell">Correo</TableHead>
            <TableHead className="hidden md:table-cell">Teléfono</TableHead>
            <TableHead className="hidden xl:table-cell">Origen</TableHead>
            <TableHead className="hidden xl:table-cell">Responsable</TableHead>
            <TableHead className="hidden sm:table-cell">{dateLabel}</TableHead>
            {actions && (
              <TableHead>
                <span className="sr-only">Acciones</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {contacts.map((contact) => (
            <TableRow key={contact.id}>
              {/* El nombre no se parte desde md; en el celular baja con el correo y el teléfono debajo. */}
              <TableCell className="max-w-64 whitespace-normal md:max-w-none md:whitespace-nowrap">
                {contact.deleted_at ? (
                  <span className="font-medium">{contact.display_name}</span>
                ) : (
                  <Link
                    to={`/app/${organizationId}/contactos/${contact.id}`}
                    className="font-medium underline-offset-4 hover:text-sky-ink hover:underline focus-visible:underline"
                  >
                    {contact.display_name}
                  </Link>
                )}
                {contact.company_name && (
                  <p className="truncate text-xs text-muted-foreground">{contact.company_name}</p>
                )}
                <div className="space-y-0.5 text-xs text-muted-foreground md:hidden">
                  {contact.email && <p className="truncate">{contact.email}</p>}
                  {contact.phone && <p className="numeric">{formatPhone(contact.phone)}</p>}
                </div>
              </TableCell>
              <TableCell className="hidden max-w-48 truncate md:table-cell">
                {contact.email ?? <span className="text-muted-foreground">—</span>}
              </TableCell>
              <TableCell className="numeric hidden md:table-cell">
                {contact.phone ? (
                  formatPhone(contact.phone)
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell className="hidden xl:table-cell">
                {contact.source ? (
                  CONTACT_SOURCES[contact.source]
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell className="hidden max-w-44 truncate xl:table-cell">
                {memberLabel(team, contact.owner_id) ?? (
                  <span className="text-muted-foreground">Sin responsable</span>
                )}
              </TableCell>
              <TableCell className="hidden text-muted-foreground sm:table-cell">
                {formatDate(dateOf(contact))}
              </TableCell>
              {actions && <TableCell className="text-right">{actions(contact)}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export function ContactsTableSkeleton() {
  return (
    <div
      className="space-y-3 rounded-xl border bg-card p-4 shadow-card"
      aria-busy="true"
      aria-label="Cargando contactos"
    >
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="flex items-center gap-4">
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="hidden h-5 w-1/4 md:block" />
          <Skeleton className="hidden h-5 w-1/6 md:block" />
          <Skeleton className="ml-auto h-5 w-20" />
        </div>
      ))}
    </div>
  )
}
