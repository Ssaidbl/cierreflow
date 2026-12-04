import { ArchiveRestoreIcon, ArrowLeftIcon, PencilIcon, UserIcon } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { PageTitle } from '@/components/shared/page-title'
import { KeyValueList, KeyValueRow } from '@/components/shared/key-value-list'
import { ErrorState } from '@/components/shared/error-state'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ActivityTimeline } from '@/features/activities/components/activity-timeline'
import { LEAD_STATUSES } from '@/features/leads/catalogs'
import { DeleteLeadDialog } from '@/features/leads/components/delete-lead-dialog'
import { FollowUpInfo, StageBadge } from '@/features/leads/components/lead-badges'
import { LeadNotFound } from '@/features/leads/components/lead-not-found'
import { useStageMover } from '@/features/leads/components/use-stage-mover'
import { useCanManageLeads, useLead, usePipeline } from '@/features/leads/hooks'
import { useDeleteLead, useRestoreLead } from '@/features/leads/mutations'
import { isPendingLead } from '@/features/leads/rules'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { memberLabel, useTeamMembers } from '@/features/organizations/team'
import { DepositCard } from '@/features/payments/components/deposit-card'
import { QuoteLinkCard } from '@/features/quotes/components/quote-link-card'
import { TargetTasks } from '@/features/tasks/components/target-tasks'
import { WhatsAppButton } from '@/features/whatsapp/components/whatsapp-button'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format'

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
    <div className="mx-auto max-w-5xl space-y-6" aria-busy="true" aria-label="Cargando oportunidad">
      <Skeleton className="h-6 w-28" />
      <Skeleton className="h-9 w-72" />
      <div className="grid gap-6 lg:grid-cols-3">
        <Skeleton className="h-80 w-full" />
        <Skeleton className="h-80 w-full lg:col-span-2" />
      </div>
    </div>
  )
}

export function LeadDetailPage() {
  const { organization } = useCurrentOrganization()
  const { leadId = '' } = useParams()
  const navigate = useNavigate()
  const canManage = useCanManageLeads()
  const lead = useLead(organization.id, leadId)
  const pipeline = usePipeline(organization.id)
  const team = useTeamMembers(organization.id)
  const mover = useStageMover(organization.id)
  const stageSelectId = useId()
  const [now] = useState(() => new Date())
  const basePath = `/app/${organization.id}/oportunidades`
  const remove = useDeleteLead(() => void navigate(basePath, { replace: true }))
  const restore = useRestoreLead()

  if (lead.isPending || pipeline.isPending) return <DetailSkeleton />
  if (lead.isError) return <ErrorState error={lead.error} onRetry={() => void lead.refetch()} />
  if (pipeline.isError) {
    return <ErrorState error={pipeline.error} onRetry={() => void pipeline.refetch()} />
  }
  if (!lead.data) return <LeadNotFound organizationId={organization.id} />

  const data = lead.data
  const stages = pipeline.data?.stages ?? []
  const stage = stages.find((item) => item.id === data.stage_id)
  const inTrash = data.deleted_at !== null
  const owner = memberLabel(team.data, data.owner_id)
  const pending = isPendingLead(data, now)

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <title>{`${data.title} · ${organization.name} · CierreFlow`}</title>
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link to={inTrash ? `${basePath}/papelera` : basePath}>
          <ArrowLeftIcon aria-hidden="true" />
          {inTrash ? 'Papelera' : 'Oportunidades'}
        </Link>
      </Button>

      {inTrash && (
        <Alert>
          <ArchiveRestoreIcon aria-hidden="true" />
          <AlertTitle>Esta oportunidad está en la papelera</AlertTitle>
          <AlertDescription>
            <p>
              Se eliminó el {formatDateTime(data.deleted_at ?? data.updated_at)}
              {memberLabel(team.data, data.deleted_by) &&
                ` (${memberLabel(team.data, data.deleted_by)})`}
              . Tu equipo no la ve hasta que la restaures.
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
        <div className="min-w-0 flex-[1_1_20rem] space-y-2">
          <PageTitle titleClassName="break-words">{data.title}</PageTitle>
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
            {stage && <StageBadge name={stage.name} type={stage.stage_type} />}
            <span className="numeric text-lg font-semibold text-foreground">
              {formatCurrency(data.value)}
            </span>
            <span className="text-sm">sin IVA</span>
          </div>
        </div>
        {!inTrash && (
          <div className="flex min-w-0 flex-wrap gap-2">
            <WhatsAppButton
              organizationId={organization.id}
              contactId={data.contact_id}
              leadId={data.id}
              phone={data.contact_phone}
            />
            <Button variant="outline" asChild>
              <Link to={`${basePath}/${data.id}/editar`}>
                <PencilIcon aria-hidden="true" />
                Editar
              </Link>
            </Button>
            {canManage && (
              <DeleteLeadDialog
                title={data.title}
                disabled={remove.isPending}
                onConfirm={() => remove.mutate(data)}
              />
            )}
          </div>
        )}
      </div>

      {/* grid-cols-1 (minmax(0, 1fr)): con una columna automática, el texto recortado de una tarea la ensanchaba y
          en una tableta la página se desbordaba. */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              <h2>Datos de la oportunidad</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            {!inTrash && stages.length > 0 && (
              <div className="grid gap-1.5">
                <Label htmlFor={stageSelectId}>Etapa</Label>
                <Select
                  value={data.stage_id}
                  onValueChange={(stageId) => {
                    const next = stages.find((item) => item.id === stageId)
                    if (next) mover.requestMove(data, next)
                  }}
                >
                  <SelectTrigger id={stageSelectId} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {stages.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <KeyValueList>
              <Detail label="Contacto">
                <Link
                  to={`/app/${organization.id}/contactos/${data.contact_id}`}
                  className="link inline-flex items-center gap-1.5"
                >
                  <UserIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                  {data.contact_name ?? 'Ver contacto'}
                </Link>
                {data.contact_company && (
                  <span className="block text-xs text-muted-foreground">
                    {data.contact_company}
                  </span>
                )}
              </Detail>
              <Detail label="Estado">
                {LEAD_STATUSES[data.status]}
                {data.closed_at && ` el ${formatDate(data.closed_at)}`}
                {pending && (
                  <span className="text-muted-foreground"> · pendiente de seguimiento</span>
                )}
              </Detail>
              {data.status === 'lost' && (
                <Detail label="Motivo de pérdida" stacked>
                  {data.lost_reason ?? (
                    <span className="text-muted-foreground">Sin especificar</span>
                  )}
                </Detail>
              )}
              <Detail label="Próximo seguimiento">
                <FollowUpInfo lead={data} now={now} />
              </Detail>
              <Detail label="Responsable">
                {owner ?? <span className="text-muted-foreground">Sin responsable</span>}
              </Detail>
              <Detail label="En esta etapa desde">{formatDateTime(data.stage_changed_at)}</Detail>
              <Detail label="Creada">
                {formatDate(data.created_at)}
                {memberLabel(team.data, data.created_by) &&
                  ` por ${memberLabel(team.data, data.created_by)}`}
              </Detail>
            </KeyValueList>
          </CardContent>
        </Card>
        <div className="space-y-6 lg:col-span-2">
          {!inTrash && <DepositCard lead={data} />}
          {!inTrash && <QuoteLinkCard lead={data} businessName={organization.name} />}
          <TargetTasks
            organizationId={organization.id}
            target={{ kind: 'lead', id: data.id }}
            targetLabel={`Oportunidad: ${data.title}`}
            isActive={!inTrash}
          />
          <ActivityTimeline
            subject={{
              organizationId: organization.id,
              target: { kind: 'lead', id: data.id },
              isActive: !inTrash,
              createdAt: data.created_at,
              createdBy: data.created_by,
              createdLabel: 'Oportunidad creada',
              emptyHint:
                'Anota aquí cada llamada, cotización o visita. Los cambios de etapa se registran solos.',
            }}
            team={team.data}
          />
        </div>
      </div>
      {mover.dialog}
    </div>
  )
}
