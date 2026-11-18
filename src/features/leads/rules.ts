import type { LeadStatus } from '@/features/leads/catalogs'

// Definiciones de negocio (CLAUDE.md, "Definiciones de negocio") y la transición de etapa, igual que en la
// base (private.prepare_lead_row). La interfaz las usa para el indicador de pendiente y la actualización
// optimista del tablero; la base tiene la última palabra.

export type LeadState = {
  status: LeadStatus
  deleted_at: string | null
  next_follow_up_at: string | null
}

export type StageRef = { id: string; stage_type: LeadStatus }

/** Activa: no está en una etapa won ni lost y no está borrada. */
export function isActiveLead(lead: Pick<LeadState, 'status' | 'deleted_at'>): boolean {
  return lead.status === 'open' && lead.deleted_at === null
}

/** Seguimiento vencido: activa y con fecha de próximo seguimiento anterior a ahora. */
export function isFollowUpOverdue(lead: LeadState, now = new Date()): boolean {
  return (
    isActiveLead(lead) &&
    lead.next_follow_up_at !== null &&
    new Date(lead.next_follow_up_at).getTime() < now.getTime()
  )
}

/** Pendiente: activa, con el próximo seguimiento vencido o sin fecha de próximo seguimiento. */
export function isPendingLead(lead: LeadState, now = new Date()): boolean {
  return isActiveLead(lead) && (lead.next_follow_up_at === null || isFollowUpOverdue(lead, now))
}

/** Venta registrada: en una etapa won y no borrada. Una cotización enviada (etapa abierta) NO cuenta. */
export function isRegisteredSale(lead: Pick<LeadState, 'status' | 'deleted_at'>): boolean {
  return lead.status === 'won' && lead.deleted_at === null
}

export type StageTransition = 'none' | 'move' | 'win' | 'lose' | 'reopen'

/** Qué significa pasar de una etapa a otra. */
export function stageTransition(from: StageRef, to: StageRef): StageTransition {
  if (from.id === to.id) return 'none'
  if (to.stage_type === 'won') return from.stage_type === 'won' ? 'move' : 'win'
  if (to.stage_type === 'lost') return from.stage_type === 'lost' ? 'move' : 'lose'
  return from.stage_type === 'open' ? 'move' : 'reopen'
}

type MovableLead = {
  stage_id: string
  status: LeadStatus
  closed_at: string | null
  stage_changed_at: string
  lost_reason: string | null
}

/**
 * La oportunidad después de moverla a `stage`, con las mismas reglas que la base:
 * won/lost guardan closed_at (nuevo si cambia de cerrada a otra cerrada), una etapa abierta lo limpia,
 * y el motivo de pérdida solo se conserva en una etapa lost.
 */
export function applyStageChange<T extends MovableLead>(
  lead: T,
  stage: StageRef,
  now = new Date(),
  lostReason: string | null = null,
): T {
  if (lead.stage_id === stage.id) return lead
  const nowIso = now.toISOString()
  const reason = lostReason?.trim() || null
  return {
    ...lead,
    stage_id: stage.id,
    status: stage.stage_type,
    stage_changed_at: nowIso,
    closed_at:
      stage.stage_type === 'open'
        ? null
        : lead.status === stage.stage_type
          ? lead.closed_at
          : nowIso,
    lost_reason: stage.stage_type === 'lost' ? reason : null,
  }
}

type SortableLead = { id: string; next_follow_up_at: string | null; created_at: string }

/** Orden dentro de una columna: próximo seguimiento ascendente (vencidas primero), sin fecha al final. */
export function compareByFollowUp(a: SortableLead, b: SortableLead): number {
  if (a.next_follow_up_at !== b.next_follow_up_at) {
    if (a.next_follow_up_at === null) return 1
    if (b.next_follow_up_at === null) return -1
    const diff = new Date(a.next_follow_up_at).getTime() - new Date(b.next_follow_up_at).getTime()
    if (diff !== 0) return diff
  }
  const created = new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  return created !== 0 ? created : a.id.localeCompare(b.id)
}
