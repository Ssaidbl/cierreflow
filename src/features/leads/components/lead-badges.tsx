import { CalendarClockIcon } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import type { LeadStatus } from '@/features/leads/catalogs'
import { isActiveLead, isFollowUpOverdue, type LeadState } from '@/features/leads/rules'
import { formatDateTime } from '@/lib/format'

const STAGE_VARIANT = { open: 'sky', won: 'success', lost: 'destructive' } as const

/** Etapa actual. Ganada y perdida se distinguen con las variantes del sistema de diseño. */
export function StageBadge({ name, type }: { name: string; type: LeadStatus }) {
  return <Badge variant={STAGE_VARIANT[type]}>{name}</Badge>
}

/**
 * Próximo seguimiento con el indicador de "pendiente" (CLAUDE.md): una oportunidad activa con el seguimiento
 * vencido o sin fecha.
 */
export function FollowUpInfo({ lead, now = new Date() }: { lead: LeadState; now?: Date }) {
  if (!isActiveLead(lead)) {
    return lead.next_follow_up_at ? (
      <span className="numeric text-muted-foreground">
        {formatDateTime(lead.next_follow_up_at)}
      </span>
    ) : (
      <span className="text-muted-foreground">—</span>
    )
  }
  if (!lead.next_follow_up_at) {
    return (
      <Badge variant="warning" title="Pendiente: no tiene fecha de próximo seguimiento">
        Sin seguimiento
      </Badge>
    )
  }
  const overdue = isFollowUpOverdue(lead, now)
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <CalendarClockIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
      <time dateTime={lead.next_follow_up_at} className="numeric">
        {formatDateTime(lead.next_follow_up_at)}
      </time>
      {overdue && (
        <Badge variant="destructive" title="Pendiente: la fecha de seguimiento ya pasó">
          Vencido
        </Badge>
      )}
    </span>
  )
}
