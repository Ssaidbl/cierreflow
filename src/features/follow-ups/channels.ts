import { toast } from 'sonner'

// Canales para avisar de los seguimientos pendientes. En el MVP solo existe el aviso dentro de la app
// (decisión del usuario: nada de correo ni WhatsApp). Un canal nuevo se agrega aquí cuando exista de verdad.

/** Lo que hay pendiente en un negocio (CLAUDE.md, "Definiciones de negocio"). */
export type FollowUpSummary = {
  /** Tareas pendientes con fecha de vencimiento anterior a ahora. */
  overdueTasks: number
  /** Oportunidades activas con el próximo seguimiento vencido o sin fecha. */
  pendingLeads: number
}

export type FollowUpChannelId = 'in_app'

export type FollowUpNotifyContext = {
  /** Abre la pantalla "Seguimientos pendientes". */
  open: () => void
}

export interface FollowUpChannel {
  readonly id: FollowUpChannelId
  /** Avisa de lo pendiente. No hace nada si no hay pendientes. */
  notify(summary: FollowUpSummary, context: FollowUpNotifyContext): void
}

export function totalPending(summary: FollowUpSummary): number {
  return summary.overdueTasks + summary.pendingLeads
}

const count = new Intl.NumberFormat('es-MX')

function plural(value: number, one: string, many: string): string {
  return `${count.format(value)} ${value === 1 ? one : many}`
}

/** "2 tareas vencidas y 1 oportunidad sin seguimiento al día." */
export function describeFollowUps(summary: FollowUpSummary): string {
  const parts = [
    summary.overdueTasks > 0 && plural(summary.overdueTasks, 'tarea vencida', 'tareas vencidas'),
    summary.pendingLeads > 0 &&
      plural(
        summary.pendingLeads,
        'oportunidad sin seguimiento al día',
        'oportunidades sin seguimiento al día',
      ),
  ].filter(Boolean)
  return parts.length === 0 ? 'Nada pendiente.' : `${parts.join(' y ')}.`
}

/** Aviso dentro de la app (toast) con un botón para abrir los seguimientos. */
export const inAppChannel: FollowUpChannel = {
  id: 'in_app',
  notify(summary, { open }) {
    const total = totalPending(summary)
    if (total === 0) return
    toast.warning(
      total === 1
        ? 'Tienes 1 seguimiento pendiente'
        : `Tienes ${count.format(total)} seguimientos pendientes`,
      {
        id: 'follow-ups-on-enter',
        // Abajo a la derecha: no tapa la cabecera ni el botón del menú en el celular.
        position: 'bottom-right',
        description: describeFollowUps(summary),
        duration: 10_000,
        action: { label: 'Ver pendientes', onClick: open },
      },
    )
  },
}

/** Canales activos. */
export const FOLLOW_UP_CHANNELS: readonly FollowUpChannel[] = [inAppChannel]
