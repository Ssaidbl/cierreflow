import type { PostgrestError } from '@supabase/supabase-js'

import type { ApplySectorTemplateResult } from '@/features/sectors/template-preview'
import type { AuditCategory } from '@/features/settings/audit'
import {
  AUDIT_CATEGORY_ACTIONS,
  AUDIT_CATEGORY_TABLES,
  AUDIT_PAGE_SIZE,
  type AuditEntry,
} from '@/features/settings/audit'
import type { SubscriptionDates } from '@/features/settings/billing'
import type { BusinessUpdate } from '@/features/settings/schemas'
import { NotAvailableError } from '@/lib/errors'
import { supabase } from '@/lib/supabase'

// Configuración del negocio con supabase-js y la sesión del usuario. Todo lo que se escribe aquí lo permite
// la RLS solo a Owner y Admin (organizations_update, pipelines_*, pipeline_stages_*); el plan, el uso y la
// bitácora también son de solo lectura para Owner y Admin (organization_subscriptions_select,
// audit_logs_select). Las RPC add_pipeline_stage y reorder_pipeline_stages son invoker.

// ── Datos del negocio ───────────────────────────────────────────────────────

export type BusinessDetails = {
  name: string
  /** Giro (business_sectors.code). Cambiarlo no cambia el embudo: eso lo hace applySectorTemplate. */
  sector: string
  city: string | null
  state: string | null
  business_phone: string | null
  tax_id: string | null
  address_line: string | null
  postal_code: string | null
}

export async function getBusinessDetails(organizationId: string): Promise<BusinessDetails> {
  const { data, error } = await supabase
    .from('organizations')
    .select('name, sector, city, state, business_phone, tax_id, address_line, postal_code')
    .eq('id', organizationId)
    .single()
  if (error) throw error
  return data
}

export async function updateBusinessDetails(organizationId: string, values: BusinessUpdate) {
  const { data, error } = await supabase
    .from('organizations')
    .update(values)
    .eq('id', organizationId)
    .select('id')
  if (error) throw error
  if (data.length === 0) {
    throw new NotAvailableError('No tienes permiso para cambiar los datos de este negocio.')
  }
}

// ── Embudo ──────────────────────────────────────────────────────────────────

export async function renamePipeline(organizationId: string, pipelineId: string, name: string) {
  const { data, error } = await supabase
    .from('pipelines')
    .update({ name })
    .eq('organization_id', organizationId)
    .eq('id', pipelineId)
    .select('id')
  if (error) throw error
  if (data.length === 0) throw new NotAvailableError('No tienes permiso para editar este embudo.')
}

export async function renameStage(organizationId: string, stageId: string, name: string) {
  const { data, error } = await supabase
    .from('pipeline_stages')
    .update({ name })
    .eq('organization_id', organizationId)
    .eq('id', stageId)
    .select('id')
  if (error) throw error
  if (data.length === 0) throw new NotAvailableError('Esta etapa ya no existe. Recarga la página.')
}

export async function addStage(pipelineId: string, name: string): Promise<string> {
  const { data, error } = await supabase.rpc('add_pipeline_stage', {
    p_pipeline_id: pipelineId,
    p_name: name,
  })
  if (error) throw error
  return data
}

/** `openStageIds`: TODAS las etapas abiertas en el orden nuevo (Ganado y Perdido siempre al final). */
export async function reorderStages(pipelineId: string, openStageIds: string[]) {
  const { error } = await supabase.rpc('reorder_pipeline_stages', {
    p_pipeline_id: pipelineId,
    p_stage_ids: openStageIds,
  })
  if (error) throw error
}

export async function deleteStage(organizationId: string, stageId: string) {
  const { error, count } = await supabase
    .from('pipeline_stages')
    .delete({ count: 'exact' })
    .eq('organization_id', organizationId)
    .eq('id', stageId)
  if (error) throw error
  if (!count) throw new NotAvailableError('Esta etapa ya no existe. Recarga la página.')
}

/**
 * "Aplicar plantilla de mi giro": RPC apply_sector_template (invoker, Owner/Admin). Usa el giro guardado en el
 * negocio; no quita etapas con oportunidades (P0001 con la lista), no aplica si Ganado o Perdido se llaman como
 * una etapa del giro (P0001) y no borra ni cambia mensajes: agrega los del giro que falten y quepan.
 */
export async function applySectorTemplate(
  organizationId: string,
): Promise<ApplySectorTemplateResult> {
  const { data, error } = await supabase.rpc('apply_sector_template', {
    p_organization_id: organizationId,
  })
  if (error) throw error
  const result = data as Partial<ApplySectorTemplateResult> | null
  return {
    sector: typeof result?.sector === 'string' ? result.sector : '',
    added: Array.isArray(result?.added) ? result.added : [],
    removed: Array.isArray(result?.removed) ? result.removed : [],
    kept: Array.isArray(result?.kept) ? result.kept : [],
    templates_added: typeof result?.templates_added === 'number' ? result.templates_added : 0,
    templates_skipped: typeof result?.templates_skipped === 'number' ? result.templates_skipped : 0,
  }
}

/** Oportunidades por etapa, incluidas las de la papelera (también impiden borrar la etapa). */
export async function countLeadsByStage(
  organizationId: string,
  stageIds: string[],
): Promise<Record<string, number>> {
  const results = await Promise.all(
    stageIds.map(async (stageId) => {
      const { count, error } = await supabase
        .from('leads')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', organizationId)
        .eq('stage_id', stageId)
      if (error) throw error
      return [stageId, count ?? 0] as const
    }),
  )
  return Object.fromEntries(results)
}

// ── Plan y uso ──────────────────────────────────────────────────────────────

export type PlanUsage = {
  plan: {
    code: string
    name: string
    description: string | null
    /** MXN al mes, sin IVA. */
    priceMonthly: number
    /** Puesta en marcha (pago único, MXN sin IVA); 0 si no tiene. */
    setupFee: number
    /** Meses de precio fijo desde planStartedOn; null si no tiene. */
    priceLockMonths: number | null
    priceMonthlyAfterLock: number | null
    maxMembers: number | null
    maxContacts: number | null
    maxActiveLeads: number | null
    maxPipelines: number | null
  }
  status: string
  /** Días de calendario ("2026-12-19"), en la zona del negocio. */
  paidUntil: string | null
  planStartedOn: string
  cancelAt: string | null
  members: number
  pendingInvitations: number
  contacts: number
  activeLeads: number
  pipelines: number
}

function headCount(result: { count: number | null; error: PostgrestError | null }): number {
  if (result.error) throw result.error
  return result.count ?? 0
}

/** Conteos con las mismas reglas que enforce_plan_limits (contactos y oportunidades sin papelera). */
export async function getPlanUsage(organizationId: string): Promise<PlanUsage | null> {
  const now = new Date().toISOString()
  const head = { count: 'exact', head: true } as const
  const [subscription, members, pending, contacts, leads, pipelines] = await Promise.all([
    supabase
      .from('organization_subscriptions')
      .select(
        'status, paid_until, plan_started_on, cancel_at, plan:plans(code, name, description, price_monthly, setup_fee, price_lock_months, price_monthly_after_lock, max_members, max_contacts, max_active_leads, max_pipelines)',
      )
      .eq('organization_id', organizationId)
      .maybeSingle(),
    supabase
      .from('organization_members')
      .select('user_id', head)
      .eq('organization_id', organizationId),
    supabase
      .from('organization_invitations')
      .select('id', head)
      .eq('organization_id', organizationId)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .gt('expires_at', now),
    supabase
      .from('contacts')
      .select('id', head)
      .eq('organization_id', organizationId)
      .is('deleted_at', null),
    supabase
      .from('leads')
      .select('id', head)
      .eq('organization_id', organizationId)
      .eq('status', 'open')
      .is('deleted_at', null),
    supabase.from('pipelines').select('id', head).eq('organization_id', organizationId),
  ])
  if (subscription.error) throw subscription.error
  if (!subscription.data) return null
  const plan = subscription.data.plan
  return {
    plan: {
      code: plan.code,
      name: plan.name,
      description: plan.description,
      priceMonthly: Number(plan.price_monthly),
      setupFee: Number(plan.setup_fee),
      priceLockMonths: plan.price_lock_months,
      priceMonthlyAfterLock:
        plan.price_monthly_after_lock === null ? null : Number(plan.price_monthly_after_lock),
      maxMembers: plan.max_members,
      maxContacts: plan.max_contacts,
      maxActiveLeads: plan.max_active_leads,
      maxPipelines: plan.max_pipelines,
    },
    status: subscription.data.status,
    paidUntil: subscription.data.paid_until,
    planStartedOn: subscription.data.plan_started_on,
    cancelAt: subscription.data.cancel_at,
    members: headCount(members),
    pendingInvitations: headCount(pending),
    contacts: headCount(contacts),
    activeLeads: headCount(leads),
    pipelines: headCount(pipelines),
  }
}

/**
 * Estado y fechas del plan para el aviso de pago vencido (BillingNotice). Solo Owner y Admin lo ven
 * (organization_subscriptions_select); el aviso ni lo pide para un member. null si no hay suscripción visible.
 */
export async function getSubscriptionDates(
  organizationId: string,
): Promise<SubscriptionDates | null> {
  const { data, error } = await supabase
    .from('organization_subscriptions')
    .select('status, paid_until, cancel_at')
    .eq('organization_id', organizationId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return { status: data.status, paidUntil: data.paid_until, cancelAt: data.cancel_at }
}

// ── Bitácora ────────────────────────────────────────────────────────────────

export async function listAuditEntries({
  organizationId,
  category,
  page,
}: {
  organizationId: string
  category: AuditCategory
  page: number
}): Promise<{ rows: AuditEntry[]; total: number }> {
  const from = (page - 1) * AUDIT_PAGE_SIZE
  // Las tablas de la categoría y, además, sus acciones resumidas (p. ej. "Importó 120 contactos"), sin traer los
  // registros de cada contacto. Tablas y acciones son constantes del código (sin texto de la persona).
  const tables = `table_name.in.(${AUDIT_CATEGORY_TABLES[category].join(',')})`
  const actions = AUDIT_CATEGORY_ACTIONS[category]
  const { data, error, count } = await supabase
    .from('audit_logs')
    .select(
      'id, action, table_name, record_id, actor_id, actor_label, subject_label, changes, created_at',
      { count: 'exact' },
    )
    .eq('organization_id', organizationId)
    .or(actions.length > 0 ? `${tables},action.in.(${actions.join(',')})` : tables)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, from + AUDIT_PAGE_SIZE - 1)
  if (error) throw error
  return { rows: data as AuditEntry[], total: count ?? 0 }
}

// ── Preferencias (organization_settings) ────────────────────────────────────
// Cualquier miembro las lee (las fechas de toda la app usan la zona); solo Owner y Admin las cambian
// (organization_settings_update; privilegio de UPDATE solo en timezone y follow_up_default_days).

export type OrganizationPreferences = {
  timezone: string
  follow_up_default_days: number
  locale: string
  currency: string
}

export async function getOrganizationPreferences(
  organizationId: string,
): Promise<OrganizationPreferences> {
  const { data, error } = await supabase
    .from('organization_settings')
    .select('timezone, follow_up_default_days, locale, currency')
    .eq('organization_id', organizationId)
    .single()
  if (error) throw error
  return data
}

export async function updateOrganizationPreferences(
  organizationId: string,
  values: Pick<OrganizationPreferences, 'timezone' | 'follow_up_default_days'>,
) {
  const { data, error } = await supabase
    .from('organization_settings')
    .update(values)
    .eq('organization_id', organizationId)
    .select('organization_id')
  if (error) throw error
  if (data.length === 0) {
    throw new NotAvailableError('No tienes permiso para cambiar las preferencias de este negocio.')
  }
}
