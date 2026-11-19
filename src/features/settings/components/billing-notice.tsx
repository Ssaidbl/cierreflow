import { TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useMatch } from 'react-router'

import { Alert, AlertDescription } from '@/components/ui/alert'
import type { OrganizationRole } from '@/features/organizations/catalogs'
import { billingState } from '@/features/settings/billing'
import { useSubscriptionDates } from '@/features/settings/hooks'
import { canManageSettings } from '@/features/team/permissions'
import { CIERREFLOW_CONTACT_EMAIL, CIERREFLOW_CONTACT_URL } from '@/lib/contact'
import { businessTimeZone, dayKeyInZone } from '@/lib/datetime'
import { formatCalendarDate } from '@/lib/format'
import { cn } from '@/lib/utils'

/**
 * Aviso de pago vencido o de plan terminado, arriba del contenido de cada pantalla del negocio. Solo para Owner y
 * Admin (CLAUDE.md: "Ver el plan y su uso"); a un member ni siquiera se le consulta la suscripción. No bloquea
 * nada: CierreFlow se sigue usando igual. En "Plan y uso" no aparece porque esa pantalla ya lo explica.
 */
export function BillingNotice({
  organizationId,
  role,
}: {
  organizationId: string
  role: OrganizationRole
}) {
  if (!canManageSettings(role)) return null
  return <BillingNoticeContent organizationId={organizationId} />
}

function BillingNoticeContent({ organizationId }: { organizationId: string }) {
  const subscription = useSubscriptionDates(organizationId)
  const onPlanPage = useMatch({ path: '/app/:orgId/configuracion/plan', end: true }) !== null
  // El Inicio abre con una franja de paisaje que sube sobre el padding del layout (-mt-4 / md:-mt-8): el aviso
  // deja ese espacio de más para no quedar pegado a ella.
  const onHome = useMatch({ path: '/app/:orgId', end: true }) !== null
  if (!subscription.data || onPlanPage) return null

  const timeZone = businessTimeZone()
  const state = billingState(subscription.data, dayKeyInZone(new Date(), timeZone), timeZone)
  const contact = (
    <a href={CIERREFLOW_CONTACT_URL} className="link">
      {CIERREFLOW_CONTACT_EMAIL}
    </a>
  )

  let message: ReactNode
  let action: ReactNode = null
  if (state.kind === 'overdue') {
    message = (
      <>
        El pago de tu plan venció el {formatCalendarDate(state.paidUntil)}. Puedes seguir usando
        CierreFlow sin problema; para renovarlo, escríbenos a {contact}.
      </>
    )
    action = (
      <Link to={`/app/${organizationId}/configuracion/plan`} className="link">
        Ver Plan y uso
      </Link>
    )
  } else if (state.kind === 'canceled' && state.ended && state.serviceEndsOn && state.exportUntil) {
    if (state.exportEnded) {
      message = (
        <>
          Tu plan terminó el {formatCalendarDate(state.serviceEndsOn)} y el plazo para exportar tus
          datos terminó el {formatCalendarDate(state.exportUntil)}. Si necesitas algo, escríbenos a{' '}
          {contact}.
        </>
      )
    } else {
      message = (
        <>
          Tu plan terminó el {formatCalendarDate(state.serviceEndsOn)}. Tienes hasta el{' '}
          {formatCalendarDate(state.exportUntil)} para exportar tus datos.
        </>
      )
      action = (
        <Link to={`/app/${organizationId}/configuracion/exportar`} className="link">
          Exportar datos
        </Link>
      )
    }
  } else {
    return null
  }

  return (
    <Alert
      role="status"
      className={cn('border-warning/40 bg-warning-soft', onHome ? 'mb-10 md:mb-14' : 'mb-6')}
      data-testid="billing-notice"
    >
      <TriangleAlertIcon aria-hidden="true" className="text-warning" />
      <AlertDescription className="text-foreground">
        <p>
          {message}
          {action && <> {action}</>}
        </p>
      </AlertDescription>
    </Alert>
  )
}
