import {
  ArrowRightIcon,
  CircleCheckIcon,
  CircleIcon,
  CircleAlertIcon,
  HistoryIcon,
  KanbanIcon,
  type LucideIcon,
} from 'lucide-react'
import { Link } from 'react-router'

import { ErrorState } from '@/components/shared/error-state'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { KeyValueList, KeyValueRow } from '@/components/shared/key-value-list'
import { ProgressBar } from '@/components/shared/progress-bar'
import type { RecentActivity, StageValue, UnpaidCharge } from '@/features/dashboard/api'
import { WhatsAppButton } from '@/features/whatsapp/components/whatsapp-button'
import {
  activityTitle,
  closeRateLabel,
  shareOf,
  type GettingStartedStep,
} from '@/features/dashboard/rules'
import { formatCurrency, formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'

const count = new Intl.NumberFormat('es-MX')

/** Proporción que acompaña a una métrica: la barra y, escrito, contra qué se compara. */
export type MetricProgress = {
  value: number
  max: number
  caption: string
  tone?: 'sky' | 'danger'
}

/** Un número con su explicación y, si aplica, un enlace a la lista que lo forma. */
export function MetricCard({
  label,
  value,
  hint,
  href,
  icon: Icon,
  progress,
  testId,
}: {
  label: string
  value: number
  hint: string
  href?: string
  icon: LucideIcon
  progress?: MetricProgress
  testId: string
}) {
  return (
    <Card size="sm" data-testid={testId}>
      <CardHeader>
        <CardDescription className="eyebrow flex items-center gap-2">
          <Icon className="size-3.5" aria-hidden="true" />
          {label}
        </CardDescription>
        <CardTitle>
          <p className="numeric text-3xl font-semibold" data-testid={`${testId}-value`}>
            {count.format(value)}
          </p>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 text-sm text-muted-foreground">
        {progress && (
          <div className="space-y-1.5">
            <ProgressBar value={progress.value} max={progress.max} tone={progress.tone} />
            <p className="numeric text-xs">{progress.caption}</p>
          </div>
        )}
        <p>{hint}</p>
        {href && (
          <Link to={href} className="link mt-auto inline-flex w-fit items-center gap-1">
            Ver
            <span className="sr-only"> {label.toLowerCase()}</span>
            <ArrowRightIcon className="size-3.5" aria-hidden="true" />
          </Link>
        )}
      </CardContent>
    </Card>
  )
}

/**
 * Ventas registradas: solo oportunidades ganadas (una cotización no es venta). Aparte, los anticipos que el banco
 * confirmó con CoDi en el periodo: dinero que ya llegó, aunque la oportunidad no esté ganada.
 */
export function SalesCard({
  amount,
  salesCount,
  collectedAmount = 0,
  collectedCount = 0,
}: {
  amount: number
  salesCount: number
  collectedAmount?: number
  collectedCount?: number
}) {
  return (
    <Card data-testid="dashboard-sales">
      <CardHeader>
        <CardDescription className="eyebrow">Ventas registradas</CardDescription>
        <CardTitle>
          <p className="numeric text-3xl font-semibold" data-testid="dashboard-sales-amount">
            {formatCurrency(amount)}
          </p>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <KeyValueList>
          <KeyValueRow label="En el periodo" valueTestId="dashboard-sales-count">
            {salesCount === 1
              ? '1 oportunidad ganada'
              : `${count.format(salesCount)} oportunidades ganadas`}
          </KeyValueRow>
          {collectedCount > 0 && (
            <KeyValueRow
              label="Cobrado con CoDi"
              valueClassName="numeric"
              valueTestId="dashboard-collected"
            >
              {formatCurrency(collectedAmount)} (
              {collectedCount === 1 ? '1 pago' : `${count.format(collectedCount)} pagos`})
            </KeyValueRow>
          )}
          <KeyValueRow label="Valores">Sin IVA</KeyValueRow>
        </KeyValueList>
        <div className="space-y-1 text-sm text-muted-foreground">
          <p>Solo cuentan las ganadas: una cotización enviada todavía no es una venta.</p>
        </div>
      </CardContent>
    </Card>
  )
}

/** Ganadas contra perdidas en el periodo y la tasa de cierre (números, sin gráfica: son tres datos). */
export function ClosingCard({
  won,
  lost,
  rate,
}: {
  won: number
  lost: number
  rate: number | null
}) {
  return (
    <Card data-testid="dashboard-closing">
      <CardHeader>
        <CardDescription className="eyebrow">Tasa de cierre</CardDescription>
        <CardTitle>
          <p className="numeric text-3xl font-semibold" data-testid="dashboard-close-rate">
            {closeRateLabel(rate)}
          </p>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <ProgressBar value={won} max={won + lost} tone="success" />
        <KeyValueList>
          <KeyValueRow label="Ganadas" valueClassName="numeric" valueTestId="dashboard-won">
            {count.format(won)}
          </KeyValueRow>
          <KeyValueRow label="Perdidas" valueClassName="numeric" valueTestId="dashboard-lost">
            {count.format(lost)}
          </KeyValueRow>
        </KeyValueList>
        <p className="text-sm text-muted-foreground">
          {rate === null
            ? 'Todavía no cierras oportunidades en este periodo.'
            : 'De las oportunidades que cerraste en el periodo, cuántas ganaste.'}
        </p>
      </CardContent>
    </Card>
  )
}

/**
 * Dónde está el dinero del embudo activo: una barra por etapa, del mismo color, proporcional al valor más
 * alto. Los números van escritos junto a cada barra (la barra no es la única forma de leer el dato).
 */
export function PipelineValueCard({
  organizationId,
  stages,
  isPending,
  error,
  onRetry,
}: {
  organizationId: string
  stages: StageValue[] | undefined
  isPending: boolean
  error: unknown
  onRetry: () => void
}) {
  const values = (stages ?? []).map((stage) => stage.totalValue)
  const total = values.reduce((sum, value) => sum + value, 0)
  return (
    <Card data-testid="dashboard-pipeline-value">
      <CardHeader>
        <CardTitle>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <KanbanIcon className="size-4 text-muted-foreground" aria-hidden="true" />
            Valor del embudo activo
          </h2>
        </CardTitle>
        <CardDescription>
          Lo que suman las oportunidades activas en cada etapa, hoy
          {stages ? `: ${formatCurrency(total)} en total` : ''}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorState error={error} onRetry={onRetry} />
        ) : isPending || !stages ? (
          <div className="space-y-3" aria-busy="true" aria-label="Cargando el valor del embudo">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-9 w-full" />
            ))}
          </div>
        ) : (
          <ol className="space-y-4">
            {stages.map((stage) => (
              <li key={stage.stageId} className="space-y-1.5" data-testid="dashboard-stage-value">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate font-medium">{stage.name}</span>
                  <span className="numeric shrink-0 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">
                      {formatCurrency(stage.totalValue)}
                    </span>{' '}
                    ·{' '}
                    {stage.leadCount === 1
                      ? '1 oportunidad'
                      : `${count.format(stage.leadCount)} oportunidades`}
                  </span>
                </div>
                <ProgressBar value={shareOf(stage.totalValue, values)} max={1} />
              </li>
            ))}
          </ol>
        )}
        <Button variant="link" className="mt-2 px-0" asChild>
          <Link to={`/app/${organizationId}/oportunidades`}>Ir al tablero</Link>
        </Button>
      </CardContent>
    </Card>
  )
}

export function RecentActivityCard({
  organizationId,
  items,
  isPending,
  error,
  onRetry,
}: {
  organizationId: string
  items: RecentActivity[] | undefined
  isPending: boolean
  error: unknown
  onRetry: () => void
}) {
  return (
    <Card data-testid="dashboard-activity">
      <CardHeader>
        <CardTitle>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <HistoryIcon className="size-4 text-muted-foreground" aria-hidden="true" />
            Actividad reciente
          </h2>
        </CardTitle>
        <CardDescription>Lo último que registró tu equipo.</CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorState error={error} onRetry={onRetry} />
        ) : isPending || !items ? (
          <div className="space-y-3" aria-busy="true" aria-label="Cargando la actividad reciente">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-10 w-full" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Todavía no hay actividad. Las notas, llamadas y cambios de etapa de tus contactos y
            oportunidades aparecerán aquí.
          </p>
        ) : (
          <ol className="divide-y">
            {items.map((item) => {
              const target = item.leadId
                ? {
                    href: `/app/${organizationId}/oportunidades/${item.leadId}`,
                    label: item.leadTitle,
                  }
                : item.contactId
                  ? {
                      href: `/app/${organizationId}/contactos/${item.contactId}`,
                      label: item.contactName,
                    }
                  : null
              return (
                <li
                  key={item.id}
                  className="space-y-0.5 py-2.5 first:pt-0 last:pb-0"
                  data-testid="dashboard-activity-item"
                >
                  <p className="text-sm">
                    <span className="font-medium">{activityTitle(item.type, item.metadata)}</span>
                    {target?.label && (
                      <>
                        {' · '}
                        <Link to={target.href} className="link">
                          {target.label}
                        </Link>
                      </>
                    )}
                  </p>
                  {item.body && item.type !== 'stage_change' && (
                    <p className="line-clamp-2 text-sm text-muted-foreground">{item.body}</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {item.authorName ?? 'Alguien que ya no tiene cuenta'} ·{' '}
                    <time dateTime={item.occurredAt}>{formatDateTime(item.occurredAt)}</time>
                  </p>
                </li>
              )
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}

/** Pasos para empezar. Se muestra hasta que el negocio registra su primera venta. */
export function GettingStartedCard({
  organizationId,
  steps,
  prominent,
}: {
  organizationId: string
  steps: GettingStartedStep[]
  prominent: boolean
}) {
  const actions: Record<string, { href: string; label: string }> = {
    contact: { href: `/app/${organizationId}/contactos/nuevo`, label: 'Agregar contacto' },
    lead: { href: `/app/${organizationId}/oportunidades/nueva`, label: 'Crear oportunidad' },
    won: { href: `/app/${organizationId}/oportunidades`, label: 'Abrir el tablero' },
  }
  const next = steps.find((step) => !step.done)
  return (
    <Card data-testid="dashboard-getting-started" className={cn(prominent && 'border-sky/40')}>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">
            {prominent ? 'Empieza en 3 pasos' : 'Para terminar de empezar'}
          </h2>
        </CardTitle>
        <CardDescription>
          {prominent
            ? 'Tu negocio todavía no tiene contactos ni oportunidades. En cuanto los registres, aquí verás tus ventas, tu embudo y lo que tienes pendiente.'
            : 'Te falta poco para ver todo tu panel con datos.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="space-y-3">
          {steps.map((step, index) => (
            <li key={step.key} className="flex items-center gap-3 text-sm">
              {step.done ? (
                <CircleCheckIcon className="size-5 shrink-0 text-success" aria-hidden="true" />
              ) : (
                <CircleIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              <span className={cn(step.done && 'text-muted-foreground line-through')}>
                {index + 1}. {step.label}
              </span>
              <span className="sr-only">{step.done ? '(hecho)' : '(pendiente)'}</span>
            </li>
          ))}
        </ol>
        {next && (
          <Button asChild>
            <Link to={actions[next.key]?.href ?? `/app/${organizationId}`}>
              {actions[next.key]?.label ?? 'Continuar'}
            </Link>
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

/**
 * Cobros (anticipo o saldo) que el cliente no pagó: el cobro venció o el banco no lo aceptó. Solo se muestra si hay alguno. El
 * mensaje lo manda la persona desde WhatsApp (panel de siempre); para cobrar otra vez, se abre la oportunidad.
 */
export function UnpaidChargesCard({
  organizationId,
  items,
}: {
  organizationId: string
  items: UnpaidCharge[]
}) {
  return (
    <Card data-testid="dashboard-unpaid">
      <CardHeader>
        <CardTitle>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <CircleAlertIcon className="size-4 text-destructive" aria-hidden="true" />
            Cobros sin pagar
          </h2>
        </CardTitle>
        <CardDescription>
          El cobro venció o el banco no lo aceptó. No se cobró nada: escríbele a tu cliente y, si
          quiere pagar, cóbrale otra vez desde la oportunidad.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {items.map((item) => (
            <li
              key={item.leadId}
              className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
              data-testid="dashboard-unpaid-item"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm">
                  <Link
                    to={`/app/${organizationId}/oportunidades/${item.leadId}`}
                    className="link font-medium"
                  >
                    {item.leadTitle}
                  </Link>
                  {item.contactName && ` · ${item.contactName}`}
                </p>
                <p className="text-sm text-muted-foreground">
                  <span className="numeric">{formatCurrency(item.amount)}</span> ·{' '}
                  {item.status === 'failed'
                    ? 'El banco no aceptó la solicitud'
                    : `Venció el ${formatDateTime(item.expiredAt)}`}
                </p>
              </div>
              {item.contactId && (
                <WhatsAppButton
                  organizationId={organizationId}
                  contactId={item.contactId}
                  leadId={item.leadId}
                  phone={item.contactPhone}
                />
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
