import { BellRingIcon, BriefcaseIcon, CalendarClockIcon, ContactIcon } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'

import { formatCountOf } from '@/lib/format'
import { segmentedGroupClass, segmentedItemClass } from '@/components/shared/segmented'
import { PageTitle } from '@/components/shared/page-title'
import { Landscape, PixelEdge } from '@/components/shared/landscape'
import { ErrorState } from '@/components/shared/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import {
  ClosingCard,
  GettingStartedCard,
  MetricCard,
  PipelineValueCard,
  RecentActivityCard,
  SalesCard,
  UnpaidChargesCard,
} from '@/features/dashboard/components/dashboard-cards'
import {
  DASHBOARD_PERIODS,
  DEFAULT_PERIOD,
  isDashboardPeriod,
  type DashboardPeriod,
} from '@/features/dashboard/catalogs'
import {
  useDashboardSummary,
  usePipelineValue,
  useRecentActivity,
  useUnpaidCharges,
} from '@/features/dashboard/hooks'
import { gettingStartedSteps, isBrandNew, periodLabel } from '@/features/dashboard/rules'
import { FollowUpsAlert } from '@/features/follow-ups/components/follow-ups-alert'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { useProfile } from '@/features/profile/hooks'
import { cn } from '@/lib/utils'
import { timeZonePhrase } from '@/features/settings/time-zones'
import { businessTimeZone } from '@/lib/datetime'

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Cargando tu resumen">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-36 w-full" />
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
    </div>
  )
}

/**
 * Inicio: lo que está pasando hoy (contactos, activas, pendientes, tareas vencidas), las ventas del periodo y
 * dónde está el dinero del embudo. Todo con datos reales calculados en la base (dashboard_*).
 */
export function DashboardPage() {
  const { organization } = useCurrentOrganization()
  const profile = useProfile()
  const firstName = profile.data?.fullName?.split(/\s+/)[0]
  const [params] = useSearchParams()
  const periodParam = params.get('periodo')
  const period: DashboardPeriod = isDashboardPeriod(periodParam) ? periodParam : DEFAULT_PERIOD
  const base = `/app/${organization.id}`

  const summary = useDashboardSummary(organization.id, DASHBOARD_PERIODS[period].code)
  const pipeline = usePipelineValue(organization.id)
  const activity = useRecentActivity(organization.id)
  const unpaid = useUnpaidCharges(organization.id)

  const data = summary.data
  const steps = data ? gettingStartedSteps(data) : []
  const brandNew = data ? isBrandNew(data) : false

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <title>{`Inicio · ${organization.name} · CierreFlow`}</title>
      {/* Franja de paisaje: de borde a borde del área de contenido (anula el padding del layout). */}
      <div className="relative -mx-4 -mt-4 h-24 overflow-hidden sm:h-28 md:-mx-8 md:-mt-8 lg:h-32">
        <Landscape scene="inicio" eager />
        <PixelEdge side="bottom" cell={5} />
      </div>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <PageTitle detail={`Así va ${organization.name}`}>
          {firstName ? `Hola, ${firstName}` : 'Inicio'}
        </PageTitle>
        {!brandNew && (
          <nav aria-label="Periodo" className="overflow-x-auto">
            <div className={segmentedGroupClass}>
              {(Object.keys(DASHBOARD_PERIODS) as DashboardPeriod[]).map((key) => (
                <Link
                  key={key}
                  to={key === DEFAULT_PERIOD ? base : `${base}?periodo=${key}`}
                  replace
                  aria-current={period === key ? 'page' : undefined}
                  className={segmentedItemClass(period === key)}
                >
                  {DASHBOARD_PERIODS[key].label}
                </Link>
              ))}
            </div>
          </nav>
        )}
      </div>

      <FollowUpsAlert organizationId={organization.id} />
      {/* Como el aviso de seguimientos: solo aparece si hay algo que atender. */}
      {unpaid.data && unpaid.data.length > 0 && (
        <UnpaidChargesCard organizationId={organization.id} items={unpaid.data} />
      )}

      {summary.isError ? (
        <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />
      ) : !data ? (
        <DashboardSkeleton />
      ) : brandNew ? (
        <GettingStartedCard organizationId={organization.id} steps={steps} prominent />
      ) : (
        <>
          {steps.some((step) => !step.done) && (
            <GettingStartedCard organizationId={organization.id} steps={steps} prominent={false} />
          )}

          <section aria-labelledby="dashboard-today" className="space-y-3">
            <h2 id="dashboard-today" className="eyebrow">
              Hoy
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                testId="dashboard-contacts"
                label="Contactos"
                value={data.totalContacts}
                hint="Contactos registrados (sin contar la papelera)."
                href={`${base}/contactos`}
                icon={ContactIcon}
              />
              <MetricCard
                testId="dashboard-active"
                label="Oportunidades activas"
                value={data.activeLeads}
                hint="En proceso: ni ganadas ni perdidas."
                href={`${base}/oportunidades`}
                icon={BriefcaseIcon}
                progress={{
                  value: data.activeLeads,
                  max: data.totalLeads,
                  caption: `de ${formatCountOf(data.totalLeads, 'registrada', 'registradas')}`,
                }}
              />
              <MetricCard
                testId="dashboard-pending"
                label="Oportunidades pendientes"
                value={data.pendingLeads}
                hint="Activas con el seguimiento vencido o sin fecha."
                href={`${base}/seguimientos`}
                icon={BellRingIcon}
                progress={{
                  value: data.pendingLeads,
                  max: data.activeLeads,
                  caption: `de ${formatCountOf(data.activeLeads, 'activa', 'activas')}`,
                  tone: 'danger',
                }}
              />
              <MetricCard
                testId="dashboard-overdue"
                label="Tareas vencidas"
                value={data.overdueTasks}
                hint="Pendientes cuya fecha ya pasó."
                href={`${base}/tareas?vista=vencidas`}
                icon={CalendarClockIcon}
              />
            </div>
          </section>

          <section aria-labelledby="dashboard-period" className="space-y-3">
            <h2 id="dashboard-period" className="eyebrow">
              {DASHBOARD_PERIODS[period].label}{' '}
              <span className="normal-case" data-testid="dashboard-period-range">
                ({periodLabel(data.periodStart, data.periodEnd)},{' '}
                {timeZonePhrase(businessTimeZone())})
              </span>
            </h2>
            <div
              className={cn(
                'grid gap-4 md:grid-cols-2',
                summary.isPlaceholderData && 'opacity-60 transition-opacity',
              )}
              aria-busy={summary.isPlaceholderData}
            >
              <SalesCard
                amount={data.salesAmount}
                salesCount={data.salesCount}
                collectedAmount={data.collectedAmount}
                collectedCount={data.collectedCount}
              />
              <ClosingCard won={data.salesCount} lost={data.lostCount} rate={data.closeRate} />
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <PipelineValueCard
              organizationId={organization.id}
              stages={pipeline.data}
              isPending={pipeline.isPending}
              error={pipeline.error}
              onRetry={() => void pipeline.refetch()}
            />
            <RecentActivityCard
              organizationId={organization.id}
              items={activity.data}
              isPending={activity.isPending}
              error={activity.error}
              onRetry={() => void activity.refetch()}
            />
          </div>
        </>
      )}
    </div>
  )
}
