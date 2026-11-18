import { useQuery } from '@tanstack/react-query'
import { GaugeIcon } from 'lucide-react'

import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { getPlanUsage } from '@/features/settings/api'
import { formatCurrency } from '@/lib/format'
import { cn } from '@/lib/utils'

const count = new Intl.NumberFormat('es-MX')

const STATUS_LABELS: Record<string, string> = {
  active: 'Activo',
  trialing: 'En prueba',
  past_due: 'Pago pendiente',
  canceled: 'Cancelado',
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
          <strong className={cn('text-foreground', full && 'text-destructive')}>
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
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={cn('h-full rounded-full bg-primary', full && 'bg-destructive')}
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
          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold">
                  Plan actual: {usage.data.plan.name}
                  <Badge variant="secondary">
                    {STATUS_LABELS[usage.data.status] ?? usage.data.status}
                  </Badge>
                </h2>
              </CardTitle>
              <CardDescription>
                {usage.data.plan.priceMonthly === 0
                  ? 'Sin costo.'
                  : `${formatCurrency(usage.data.plan.priceMonthly)} al mes.`}{' '}
                {usage.data.plan.description}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button disabled aria-describedby="change-plan-help">
                Cambiar plan
              </Button>
              <p id="change-plan-help" className="text-sm text-muted-foreground">
                <Badge variant="outline" className="mr-2">
                  Próximamente
                </Badge>
                {organization.role === 'owner'
                  ? 'Por ahora solo existe el plan gratuito.'
                  : 'Por ahora solo existe el plan gratuito. Cuando haya otros, solo el propietario podrá cambiarlo.'}
              </p>
            </CardContent>
          </Card>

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
