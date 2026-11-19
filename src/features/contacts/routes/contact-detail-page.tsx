import {
  ArrowLeftIcon,
  ArchiveRestoreIcon,
  BuildingIcon,
  MailIcon,
  PencilIcon,
  PhoneIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { PageTitle } from '@/components/shared/page-title'
import { KeyValueList, KeyValueRow } from '@/components/shared/key-value-list'
import { ErrorState } from '@/components/shared/error-state'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { CONTACT_SOURCES } from '@/features/contacts/catalogs'
import { ActivityTimeline } from '@/features/activities/components/activity-timeline'
import { ContactNotFound } from '@/features/contacts/components/contact-not-found'
import { DeleteContactDialog } from '@/features/contacts/components/delete-contact-dialog'
import { useCanManageContacts, useContact } from '@/features/contacts/hooks'
import { useDeleteContact, useRestoreContact } from '@/features/contacts/mutations'
import { ContactLeads } from '@/features/leads/components/contact-leads'
import { useContactLeads } from '@/features/leads/hooks'
import { isActiveLead } from '@/features/leads/rules'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { memberLabel, useTeamMembers } from '@/features/organizations/team'
import { TargetTasks } from '@/features/tasks/components/target-tasks'
import { WhatsAppButton } from '@/features/whatsapp/components/whatsapp-button'
import { formatDate, formatDateTime } from '@/lib/format'
import { formatPhone } from '@/lib/phone'

function Detail({
  label,
  children,
  stacked,
}: {
  label: string
  children: ReactNode
  stacked?: boolean
}) {
  return (
    <KeyValueRow label={label} stacked={stacked} valueClassName="font-normal">
      {children}
    </KeyValueRow>
  )
}

function DetailSkeleton() {
  return (
    <div className="mx-auto max-w-5xl space-y-6" aria-busy="true" aria-label="Cargando contacto">
      <Skeleton className="h-6 w-28" />
      <Skeleton className="h-9 w-72" />
      <div className="grid gap-6 lg:grid-cols-3">
        <Skeleton className="h-80 w-full" />
        <Skeleton className="h-80 w-full lg:col-span-2" />
      </div>
    </div>
  )
}

export function ContactDetailPage() {
  const { organization } = useCurrentOrganization()
  const { contactId = '' } = useParams()
  const navigate = useNavigate()
  const canManage = useCanManageContacts()
  const contact = useContact(organization.id, contactId)
  const team = useTeamMembers(organization.id)
  const listPath = `/app/${organization.id}/contactos`
  const remove = useDeleteContact(() => void navigate(listPath, { replace: true }))
  const restore = useRestoreContact()
  const leads = useContactLeads(organization.id, contactId, contact.data != null)

  if (contact.isPending) return <DetailSkeleton />
  if (contact.isError) {
    return <ErrorState error={contact.error} onRetry={() => void contact.refetch()} />
  }
  if (!contact.data) return <ContactNotFound organizationId={organization.id} />

  const data = contact.data
  const inTrash = data.deleted_at !== null
  const owner = memberLabel(team.data, data.owner_id)
  const activeLeads = leads.data?.filter(isActiveLead).length ?? 0

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <title>{`${data.display_name} · ${organization.name} · CierreFlow`}</title>
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link to={inTrash ? `${listPath}/papelera` : listPath}>
          <ArrowLeftIcon aria-hidden="true" />
          {inTrash ? 'Papelera' : 'Contactos'}
        </Link>
      </Button>

      {inTrash && (
        <Alert>
          <ArchiveRestoreIcon aria-hidden="true" />
          <AlertTitle>Este contacto está en la papelera</AlertTitle>
          <AlertDescription>
            <p>
              Se eliminó el {formatDateTime(data.deleted_at ?? data.updated_at)}
              {memberLabel(team.data, data.deleted_by) &&
                ` (${memberLabel(team.data, data.deleted_by)})`}
              . Tu equipo no lo ve hasta que lo restaures.
            </p>
            <Button
              size="sm"
              className="mt-2"
              disabled={restore.isPending}
              onClick={() => restore.mutate(data)}
            >
              Restaurar
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Las acciones van a la derecha del título solo si caben (con el menú abierto en una tableta, no): el
          título conserva al menos 20rem y las acciones bajan a otra línea en vez de desbordar la página. */}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 flex-[1_1_20rem] space-y-1">
          <PageTitle titleClassName="break-words">{data.display_name}</PageTitle>
          {(data.job_title || data.company_name) && (
            <p className="text-muted-foreground">
              {[data.job_title, data.company_name].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        {!inTrash && (
          <div className="flex min-w-0 flex-wrap gap-2">
            <WhatsAppButton
              organizationId={organization.id}
              contactId={data.id}
              phone={data.phone}
            />
            <Button variant="outline" asChild>
              <Link to={`${listPath}/${data.id}/editar`}>
                <PencilIcon aria-hidden="true" />
                Editar
              </Link>
            </Button>
            {canManage && (
              <DeleteContactDialog
                name={data.display_name}
                disabled={remove.isPending}
                activeLeads={activeLeads}
                onConfirm={() => remove.mutate(data)}
              />
            )}
          </div>
        )}
      </div>

      {/* grid-cols-1 (minmax(0, 1fr)): con una columna automática, el texto recortado de una tarea la ensanchaba y
          en una tableta la página se desbordaba. */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                <h2>Datos del contacto</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <KeyValueList>
                <Detail label="Correo">
                  {data.email ? (
                    <a
                      href={`mailto:${data.email}`}
                      className="link inline-flex items-center gap-1.5 font-normal"
                    >
                      <MailIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                      {data.email}
                    </a>
                  ) : (
                    <span className="text-muted-foreground">Sin correo</span>
                  )}
                </Detail>
                <Detail label="Teléfono">
                  {data.phone ? (
                    <a
                      href={`tel:${data.phone}`}
                      className="link numeric inline-flex items-center gap-1.5 font-normal"
                    >
                      <PhoneIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                      {formatPhone(data.phone)}
                    </a>
                  ) : (
                    <span className="text-muted-foreground">Sin teléfono</span>
                  )}
                </Detail>
                {data.company_name && (
                  <Detail label="Empresa">
                    <span className="inline-flex items-center gap-1.5">
                      <BuildingIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                      {data.company_name}
                    </span>
                  </Detail>
                )}
                <Detail label="¿Cómo llegó?">
                  {data.source ? (
                    CONTACT_SOURCES[data.source]
                  ) : (
                    <span className="text-muted-foreground">Sin especificar</span>
                  )}
                </Detail>
                <Detail label="Responsable">
                  {owner ?? <span className="text-muted-foreground">Sin responsable</span>}
                </Detail>
                <Detail label="Agregado">
                  {formatDate(data.created_at)}
                  {memberLabel(team.data, data.created_by) &&
                    ` por ${memberLabel(team.data, data.created_by)}`}
                </Detail>
                {data.notes && (
                  <Detail label="Notas generales" stacked>
                    <span className="whitespace-pre-wrap">{data.notes}</span>
                  </Detail>
                )}
              </KeyValueList>
            </CardContent>
          </Card>
          <ContactLeads
            organizationId={organization.id}
            contactId={data.id}
            leads={leads.data}
            isPending={leads.isPending}
            error={leads.error}
            canCreate={!inTrash}
          />
        </div>
        <div className="space-y-6 lg:col-span-2">
          <TargetTasks
            organizationId={organization.id}
            target={{ kind: 'contact', id: data.id }}
            targetLabel={`Contacto: ${data.display_name}`}
            isActive={!inTrash}
          />
          <ActivityTimeline
            subject={{
              organizationId: organization.id,
              target: { kind: 'contact', id: data.id },
              isActive: !inTrash,
              createdAt: data.created_at,
              createdBy: data.created_by,
              createdLabel: 'Contacto agregado',
              emptyHint:
                'Todavía no hay registros. Anota aquí cada llamada, visita o acuerdo para que tu equipo sepa en qué va este contacto.',
            }}
            team={team.data}
          />
        </div>
      </div>
    </div>
  )
}
