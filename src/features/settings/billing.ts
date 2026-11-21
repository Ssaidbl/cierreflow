import { addCalendarDays, addCalendarMonths, dayKeyInZone } from '@/lib/datetime'
import { formatCalendarDate, formatCurrency } from '@/lib/format'

// Plan y pagos (Plan Fundador, 2026-11-19). CierreFlow no cobra solo: el administrador registra cada pago con
// `pnpm admin:set-plan` (private.admin_set_plan) y la suscripción guarda hasta qué día está pagado. Aquí solo se
// decide qué se le dice al negocio; nada se bloquea por un pago vencido.

/** Días para exportar los datos después de que termina el servicio de un plan cancelado (Términos §2). */
export const EXPORT_DAYS_AFTER_SERVICE = 30

export type SubscriptionDates = {
  status: string
  /** Último día pagado, incluido ("2026-12-19"), en la zona del negocio. null = sin cobro. */
  paidUntil: string | null
  /** Instante en que termina el servicio de un plan cancelado (00:00 del día siguiente al último). */
  cancelAt: string | null
}

export type BillingState =
  | { kind: 'current' }
  | { kind: 'overdue'; paidUntil: string }
  | {
      kind: 'canceled'
      /** Último día de servicio; null si la suscripción no lo dice. */
      serviceEndsOn: string | null
      /** Último día para exportar los datos. */
      exportUntil: string | null
      /** El servicio ya terminó (hoy es posterior a serviceEndsOn). */
      ended: boolean
      /** También pasó el plazo para exportar. */
      exportEnded: boolean
    }

/**
 * Estado del pago hoy (`today`: "2026-11-19" en la zona del negocio). Vencido: "pagado hasta" ya pasó y el plan
 * sigue activo. Cancelado: el servicio termina el día anterior a cancel_at (lo fija private.admin_cancel_plan: el
 * último día pagado; un día anterior si el cliente pidió terminar antes; o, si el pago ya había vencido, el día en
 * que se canceló) y después hay 30 días para exportar. Sin cancel_at, se usa "pagado hasta". No hay reembolsos
 * (Términos §3).
 */
export function billingState(
  subscription: SubscriptionDates,
  today: string,
  timeZone: string,
): BillingState {
  if (subscription.status === 'canceled') {
    const serviceEndsOn = subscription.cancelAt
      ? addCalendarDays(dayKeyInZone(new Date(subscription.cancelAt), timeZone), -1)
      : subscription.paidUntil
    if (!serviceEndsOn) {
      return {
        kind: 'canceled',
        serviceEndsOn,
        exportUntil: null,
        ended: false,
        exportEnded: false,
      }
    }
    const exportUntil = addCalendarDays(serviceEndsOn, EXPORT_DAYS_AFTER_SERVICE)
    return {
      kind: 'canceled',
      serviceEndsOn,
      exportUntil,
      ended: serviceEndsOn < today,
      exportEnded: exportUntil < today,
    }
  }
  if (subscription.paidUntil && subscription.paidUntil < today) {
    return { kind: 'overdue', paidUntil: subscription.paidUntil }
  }
  return { kind: 'current' }
}

export type PlanStatusBadge = {
  label: string
  variant: 'success' | 'warning' | 'secondary' | 'sky'
}

export function planStatusBadge(status: string, state: BillingState): PlanStatusBadge {
  if (state.kind === 'canceled') return { label: 'Cancelado', variant: 'secondary' }
  if (state.kind === 'overdue' || status === 'past_due') {
    return { label: 'Pago vencido', variant: 'warning' }
  }
  if (status === 'trialing') return { label: 'En prueba', variant: 'sky' }
  return { label: 'Activo', variant: 'success' }
}

export type PlanPricing = {
  priceMonthly: number
  setupFee: number
  priceLockMonths: number | null
  priceMonthlyAfterLock: number | null
}

/** "$699.00 MXN" (los precios del catálogo no incluyen IVA). */
const money = (value: number) => `${formatCurrency(value)} MXN`

/**
 * Renglones del precio. Con precio fijo, cuenta desde el día en que el negocio entró al plan (`planStartedOn`);
 * al terminar ese plazo, el precio vigente es el posterior.
 */
export function describePlanPrice(
  plan: PlanPricing,
  planStartedOn: string,
  today: string,
): string[] {
  if (plan.priceMonthly === 0 && plan.setupFee === 0) return ['Sin costo.']
  const lines: string[] = []
  const months = plan.priceLockMonths
  const after = plan.priceMonthlyAfterLock
  if (months !== null && after !== null) {
    const term = `${months} ${months === 1 ? 'mes' : 'meses'}`
    const started = formatCalendarDate(planStartedOn)
    const lockEndsOn = addCalendarMonths(planStartedOn, months)
    if (today < lockEndsOn) {
      lines.push(
        `${money(plan.priceMonthly)} al mes, más IVA.`,
        `Precio fijo durante ${term} desde tu alta (${started}); después, ${money(after)} al mes, más IVA.`,
      )
    } else {
      lines.push(
        `${money(after)} al mes, más IVA.`,
        `Tu precio fijo de ${term} desde tu alta (${started}) terminó el ${formatCalendarDate(addCalendarDays(lockEndsOn, -1))}.`,
      )
    }
  } else {
    lines.push(`${money(plan.priceMonthly)} al mes, más IVA.`)
  }
  if (plan.setupFee > 0) {
    lines.push(`Puesta en marcha: ${money(plan.setupFee)} (pago único, más IVA).`)
  }
  return lines
}
