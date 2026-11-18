import { listLeads, type Lead } from '@/features/leads/api'
import { supabase } from '@/lib/supabase'

// Oportunidades pendientes (CLAUDE.md): activas (etapa abierta y no borradas) con el próximo seguimiento vencido
// o sin fecha. Misma consulta que el filtro "Pendientes" de la lista de oportunidades.

/** Valor para un filtro `or` de PostgREST (las fechas ISO llevan ":" y "."). */
const quoted = (value: string) => `"${value}"`

export async function countPendingLeads(organizationId: string, now = new Date()): Promise<number> {
  const { count, error } = await supabase
    .from('lead_list')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', organizationId)
    .is('deleted_at', null)
    .eq('status', 'open')
    .or(`next_follow_up_at.is.null,next_follow_up_at.lt.${quoted(now.toISOString())}`)
  if (error) throw error
  return count ?? 0
}

/** Vencidas primero (la más atrasada arriba) y al final las que no tienen fecha. */
export async function listPendingLeads(
  organizationId: string,
  now: Date,
  ownerId?: string,
  limit = 100,
): Promise<{ leads: Lead[]; total: number }> {
  const result = await listLeads({
    organizationId,
    followUp: 'pendiente',
    ownerId,
    sort: 'seguimiento',
    pageSize: limit,
    now,
  })
  return { leads: result.leads, total: result.total }
}
