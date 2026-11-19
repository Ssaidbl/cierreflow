import { useQuery } from '@tanstack/react-query'
import { GaugeIcon, TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { getPlanUsage, type PlanUsage } from '@/features/settings/api'
import {
  billingState,
  describePlanPrice,
  EXPORT_DAYS_AFTER_SERVICE,
  planStatusBadge,
  type BillingState,
} from '@/features/settings/billing'
import { CIERREFLOW_CONTACT_EMAIL, CIERREFLOW_CONTACT_URL } from '@/lib/contact'
import { businessTimeZone, dayKeyInZone } from '@/lib/datetime'
import { formatCalendarDate } from '@/lib/format'
import { cn } from '@/lib/utils'

const count = new Intl.NumberFormat('es-MX')

function ContactLink() {
  return (
    <a href={CIERREFLOW_CONTACT_URL} className="link">
      {CIERREFLOW_CONTACT_EMAIL}
    </a>
  )
}

function BillingAlert({ children }: { children: ReactNode }) {
  return (
    <Alert
      role="status"
      className="border-warning/40 bg-warning-soft"
      data-testid="plan-billing-alert"
    >
      <TriangleAlertIcon aria-hidden="true" className="text-warning" />
      <AlertDescription className="text-foreground">
        <p>{children}</p>
      </AlertDescription>
    </Alert>
  )
}

/** Plan cancelado: hasta cuándo hay servicio y hasta cuándo se pueden exportar los datos. */
function CanceledText({
  state,
  organizationId,
}: {
  state: Extract<BillingState, { kind: 'canceled' }>
  organizationId: string
}) {
  const exportLink = (
    <Link to={`/app/${organizationId}/configuracion/exportar`} className="link">
      Configuración → Exportar datos
    </Link>
  )
  if (!state.serviceEndsOn || !state.exportUntil) return <>Tu plan está cancelado.</>
  const ends = formatCalendarDate(state.serviceEndsOn)
  const exportUntil = formatCalendarDate(state.exportUntil)
  if (!state.ended) {
    return (
      <>
        Tu plan está cancelado. Puedes usar CierreFlow hasta el {ends}. Después tienes{' '}
        {EXPORT_DAYS_AFTER_SERVICE} días, hasta el {exportUntil}, para exportar tus datos desde{' '}
        {exportLink}.
      </>
    )
  }
  if (!state.exportEnded) {
    return (
      <>
        Tu plan está cancelado: terminó el {ends}. Tienes hasta el {exportUntil} para exportar tus
        datos desde {exportLink}.
      </>
    )
  }
  return (
    <>
      Tu plan está cancelado: terminó el {ends} y el plazo para exportar tus datos terminó el{' '}
      {exportUntil}.
    </>
  )
}

function CurrentPlanCard({ data, organizationId }: { data: PlanUsage; organizationId: string }) {
  const timeZone = businessTimeZone()
  const today = dayKeyInZone(new Date(), timeZone)
  const state = billingState(data, today, timeZone)
  const badge = planStatusBadge(data.status, state)
  const priceLines = describePlanPrice(data.plan, data.planStartedOn, today)

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold">
            Plan actual: {data.plan.name}
            <Badge variant={badge.variant} data-testid="plan-status">
              {badge.label}
            </Badge>
          </h2>
        </CardTitle>
        {data.plan.description && <CardDescription>{data.plan.description}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1" data-testid="plan-price">
          {priceLines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        {data.paidUntil && (
          <p>
            Pagado hasta: <strong>{formatCalendarDate(data.paidUntil)}</strong>
          </p>
        )}
        {state.kind === 'overdue' && (
          <BillingAlert>
            Tu pago venció el {formatCalendarDate(state.paidUntil)}. Puedes seguir usando
            CierreFlow; para renovarlo, escríbenos a <ContactLink />.
          </BillingAlert>
        )}
        {state.kind === 'canceled' && (
          <BillingAlert>
            <CanceledText state={state} organizationId={organizationId} />
          </BillingAlert>
        )}
        <p className="text-sm text-muted-foreground">
          Para pagos o cambios de plan escríbenos a <ContactLink />.
        </p>
      </CardContent>
    </Card>
  )
}

function UsageMeter({
  label,
  used,
  limit,
  hint,
  warnWhenFull = true,
}: {
  label: string
  used: number
  limit: number | null
  hint?: string
  /** Embudos: usar el único que incluye el plan es lo normal, no una alerta. */
  warnWhenFull?: boolean
}) {
  const ratio = limit ? Math.min(1, used / limit) : 0
  const full = warnWhenFull && limit !== null && used >= limit
  return (
    <div className="space-y-2" data-testid="usage-meter">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium">{label}</span>
        <span className="text-sm text-muted-foreground">
          <strong className={cn('numeric text-foreground', full && 'text-danger')}>
            {count.format(used)}
          </strong>{' '}
          {limit === null ? '(sin límite)' : `de ${count.format(limit)}`}
        </span>
      </div>
      {limit !== null && (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={used}
          aria-valuetext={`${count.format(used)} de ${count.format(limit)}`}
          className="h-1.5 overflow-hidden rounded-full bg-track"
        >
          <div
            className={cn('h-full rounded-full bg-sky', full && 'bg-danger')}
            style={{ width: `${ratio * 100}%` }}
          />
        </div>
      )}
      {(hint || full) && (
        <p className="text-sm text-muted-foreground">
          {full ? 'Llegaste al límite de tu plan. ' : ''}
          {hint}
        </p>
      )}
    </div>
  )
}

export function PlanPage() {
  const { organization } = useCurrentOrganization()
  const usage = useQuery({
    queryKey: ['plan-usage', organization.id],
    queryFn: () => getPlanUsage(organization.id),
  })

  return (
    <div className="space-y-6">
      <title>{`Plan y uso · ${organization.name} · CierreFlow`}</title>
      {usage.isError ? (
        <ErrorState error={usage.error} onRetry={() => void usage.refetch()} />
      ) : usage.isPending ? (
        <div className="space-y-4" aria-busy="true" aria-label="Cargando el plan">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : usage.data === null ? (
        <EmptyState
          icon={GaugeIcon}
          title="Este negocio no tiene un plan asignado"
          description="No encontramos el plan de tu negocio. Escríbenos para revisarlo."
        />
      ) : (
        <>
          <CurrentPlanCard data={usage.data} organizationId={organization.id} />

          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="text-base font-semibold">Uso del plan</h2>
              </CardTitle>
              <CardDescription>Cuánto usa tu negocio de lo que incluye el plan.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <UsageMeter
                label="Personas en el equipo"
                used={usage.data.members + usage.data.pendingInvitations}
                limit={usage.data.plan.maxMembers}
                hint={
                  usage.data.pendingInvitations > 0
                    ? `${count.format(usage.data.members)} en el equipo y ${count.format(usage.data.pendingInvitations)} ${usage.data.pendingInvitations === 1 ? 'invitación pendiente' : 'invitaciones pendientes'}.`
                    : 'Incluye al propietario. Las invitaciones pendientes también ocupan lugar.'
                }
              />
              <UsageMeter
                label="Contactos"
                used={usage.data.contacts}
                limit={usage.data.plan.maxContacts}
                hint="No cuentan los que están en la papelera."
              />
              <UsageMeter
                label="Oportunidades activas"
                used={usage.data.activeLeads}
                limit={usage.data.plan.maxActiveLeads}
                hint="Las ganadas, las perdidas y las de la papelera no cuentan."
              />
              <UsageMeter
                label="Embudos"
                used={usage.data.pipelines}
                limit={usage.data.plan.maxPipelines}
                warnWhenFull={false}
                hint="Tu embudo de ventas: sus etapas se editan en la sección Embudo."
              />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
