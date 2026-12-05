import type { DashboardPeriodCode } from '@/features/dashboard/catalogs'
import { supabase } from '@/lib/supabase'

// Panel de Inicio. Todos los números los calcula la base (funciones SECURITY INVOKER con la RLS de quien
// consulta): al navegador solo llegan los totales, nunca las filas. Ver supabase/migrations/…_dashboard.sql.

export type DashboardSummary = {
  periodStart: string
  periodEnd: string
  totalContacts: number
  totalLeads: number
  activeLeads: number
  pendingLeads: number
  overdueTasks: number
  salesAmount: number
  salesCount: number
  lostCount: number
  /** Ganadas / (ganadas + perdidas) en el periodo; null si no hubo cierres. */
  closeRate: number | null
  hasWon: boolean
  /** Pagos con CoDi que el banco confirmó en el periodo (no son ventas registradas). */
  collectedAmount: number
  collectedCount: number
}

export async function getDashboardSummary(
  organizationId: string,
  period: DashboardPeriodCode,
): Promise<DashboardSummary> {
  const { data, error } = await supabase.rpc('dashboard_summary', {
    p_organization_id: organizationId,
    p_period: period,
  })
  if (error) throw error
  const row = data[0]
  if (!row) throw new Error('El resumen no devolvió datos.')
  return {
    periodStart: row.period_start,
    periodEnd: row.period_end,
    totalContacts: row.total_contacts,
    totalLeads: row.total_leads,
    activeLeads: row.active_leads,
    pendingLeads: row.pending_leads,
    overdueTasks: row.overdue_tasks,
    salesAmount: Number(row.sales_amount),
    salesCount: row.sales_count,
    lostCount: row.lost_count,
    closeRate: row.close_rate === null ? null : Number(row.close_rate),
    hasWon: row.has_won,
    collectedAmount: Number(row.collected_amount),
    collectedCount: row.collected_count,
  }
}

export type StageValue = { stageId: string; name: string; leadCount: number; totalValue: number }

/** Etapas abiertas del embudo, en orden, con sus oportunidades activas y la suma de su valor. */
export async function getPipelineValue(organizationId: string): Promise<StageValue[]> {
  const { data, error } = await supabase.rpc('dashboard_pipeline_value', {
    p_organization_id: organizationId,
  })
  if (error) throw error
  return data.map((row) => ({
    stageId: row.stage_id,
    name: row.stage_name,
    leadCount: row.lead_count,
    totalValue: Number(row.total_value),
  }))
}

export type RecentActivity = {
  id: string
  type: string
  body: string | null
  metadata: Record<string, unknown>
  occurredAt: string
  authorName: string | null
  contactId: string | null
  contactName: string | null
  leadId: string | null
  leadTitle: string | null
}

export async function getRecentActivity(
  organizationId: string,
  limit: number,
): Promise<RecentActivity[]> {
  const { data, error } = await supabase.rpc('dashboard_recent_activity', {
    p_organization_id: organizationId,
    p_limit: limit,
  })
  if (error) throw error
  return data.map((row) => ({
    id: row.id,
    type: row.type,
    body: row.body,
    metadata: (row.metadata ?? {}) as Record<string, unknown>,
    occurredAt: row.occurred_at,
    authorName: row.author_name,
    contactId: row.contact_id,
    contactName: row.contact_name,
    leadId: row.lead_id,
    leadTitle: row.lead_title,
  }))
}

export type UnpaidCharge = {
  leadId: string
  leadTitle: string
  contactId: string | null
  contactName: string | null
  contactPhone: string | null
  amount: number
  /** expired: venció sin pagarse. failed: el banco no aceptó la solicitud. */
  status: 'expired' | 'failed'
  expiredAt: string
}

/** Oportunidades abiertas cuyo último cobro enviado venció o fue rechazado, sin pago después (máx. 20). */
export async function getUnpaidCharges(organizationId: string): Promise<UnpaidCharge[]> {
  const { data, error } = await supabase.rpc('unpaid_charges', {
    p_organization_id: organizationId,
  })
  if (error) throw error
  return data.map((row) => ({
    leadId: row.lead_id,
    leadTitle: row.lead_title,
    contactId: row.contact_id,
    contactName: row.contact_name,
    contactPhone: row.contact_phone,
    amount: Number(row.amount),
    status: row.status === 'failed' ? 'failed' : 'expired',
    expiredAt: row.expired_at,
  }))
}
