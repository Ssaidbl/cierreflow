import { BellRingIcon } from 'lucide-react'
import { Link } from 'react-router'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { describeFollowUps, totalPending } from '@/features/follow-ups/channels'
import { useFollowUpSummary } from '@/features/follow-ups/hooks'

const count = new Intl.NumberFormat('es-MX')

/** En el Inicio: cuántos seguimientos hay pendientes y un acceso directo. No se muestra si no hay. */
export function FollowUpsAlert({ organizationId }: { organizationId: string }) {
  const summary = useFollowUpSummary(organizationId)
  if (!summary.data) return null
  const total = totalPending(summary.data)
  if (total === 0) return null
  return (
    <Alert>
      <BellRingIcon aria-hidden="true" />
      <AlertTitle>
        {total === 1
          ? 'Tienes 1 seguimiento pendiente'
          : `Tienes ${count.format(total)} seguimientos pendientes`}
      </AlertTitle>
      <AlertDescription>
        <p>{describeFollowUps(summary.data)}</p>
        <Button size="sm" className="mt-2" asChild>
          <Link to={`/app/${organizationId}/seguimientos`}>Ver pendientes</Link>
        </Button>
      </AlertDescription>
    </Alert>
  )
}
