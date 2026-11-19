import { normalizeSearchTerm } from '@/features/contacts/search'
import {
  LEADS_PAGE_SIZE,
  type FollowUpFilter,
  type LeadSort,
  type LeadStatus,
} from '@/features/leads/catalogs'
import type { LeadWrite } from '@/features/leads/schemas'
import { errorCode, NotAvailableError } from '@/lib/errors'
import { insertOnce, newRequestId } from '@/lib/idempotency'
import { supabase } from '@/lib/supabase'

// Acceso a datos de oportunidades con supabase-js y la sesión del usuario: la RLS decide qué se ve y qué se
// puede cambiar. Las lecturas usan la vista lead_list (security_invoker: misma RLS que leads), que agrega el
// nombre del contacto y el texto de búsqueda. Cada consulta filtra además por el negocio de la URL.

export type Stage = {
  id: string
  name: string
  stage_type: LeadStatus
  position: number
}

export type Pipeline = { id: string; name: string; stages: Stage[] }

export type Lead = {
  id: string
  organization_id: string
  contact_id: string
  pipeline_id: string
  stage_id: string
  title: string
  value: number
  next_follow_up_at: string | null
  owner_id: string | null
  status: LeadStatus
  stage_changed_at: string
  closed_at: string | null
  lost_reason: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
  deleted_by: string | null
  contact_name: string | null
  contact_company: string | null
  /** Teléfono (E.164) y nombre del contacto, para escribirle por WhatsApp. */
  contact_phone: string | null
  contact_first_name: string | null
}

const LEAD_COLUMNS =
  'id, organization_id, contact_id, pipeline_id, stage_id, title, value, next_follow_up_at, owner_id, status, stage_changed_at, closed_at, lost_reason, created_by, created_at, updated_at, deleted_at, deleted_by, contact_name, contact_company, contact_phone, contact_first_name'

/** Valor para un filtro `or` de PostgREST (las fechas ISO llevan ":" y ".", que deben ir entre comillas). */
const quoted = (value: string) => `"${value}"`

/** Embudo por defecto del negocio con sus etapas en orden (en el MVP hay uno solo). */
export async function getDefaultPipeline(organizationId: string): Promise<Pipeline | null> {
  const { data, error } = await supabase
    .from('pipelines')
    .select('id, name, stages:pipeline_stages(id, name, stage_type, position)')
    .eq('organization_id', organizationId)
    .eq('is_default', true)
    .order('position', { referencedTable: 'pipeline_stages', ascending: true })
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return { id: data.id, name: data.name, stages: data.stages as Stage[] }
}

export type LeadListParams = {
  organizationId: string
  search?: string
  stageId?: string
  /** id del responsable, o 'none' para las que no tienen. */
  ownerId?: string
  followUp?: FollowUpFilter
  sort?: LeadSort
  page?: number
  pageSize?: number
  /** true = papelera (solo Owner y Admin; para un member la RLS devuelve 0 filas). */
  trash?: boolean
  /** "Ahora" para los filtros de seguimiento (se fija en la interfaz para no cambiar la consulta). */
  now?: Date
}

export type LeadListResult = { leads: Lead[]; total: number; outOfRange: boolean }

export async function listLeads({
  organizationId,
  search,
  stageId,
  ownerId,
  followUp,
  sort = 'seguimiento',
  page = 1,
  pageSize = LEADS_PAGE_SIZE,
  trash = false,
  now = new Date(),
}: LeadListParams): Promise<LeadListResult> {
  // RPC por POST (search_leads, security invoker): el término —servicio, nombre, correo o teléfono del
  // contacto— va en el cuerpo, no en la URL que guardan los logs (SECURITY.md §8, S9-4).
  const term = search ? normalizeSearchTerm(search) : null
  let query = supabase
    .rpc(
      'search_leads',
      { p_organization_id: organizationId, p_search: term ?? undefined },
      { count: 'exact' },
    )
    .select(LEAD_COLUMNS)

  query = trash ? query.not('deleted_at', 'is', null) : query.is('deleted_at', null)

  if (stageId) query = query.eq('stage_id', stageId)
  if (ownerId === 'none') query = query.is('owner_id', null)
  else if (ownerId) query = query.eq('owner_id', ownerId)
  const nowIso = now.toISOString()
  if (followUp === 'vencido') {
    query = query.eq('status', 'open').lt('next_follow_up_at', nowIso)
  } else if (followUp === 'pendiente') {
    query = query
      .eq('status', 'open')
      .or(`next_follow_up_at.is.null,next_follow_up_at.lt.${quoted(nowIso)}`)
  }

  if (trash) query = query.order('deleted_at', { ascending: false })
  else if (sort === 'recientes') query = query.order('created_at', { ascending: false })
  else if (sort === 'valor') query = query.order('value', { ascending: false })
  else {
    query = query
      .order('next_follow_up_at', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true })
  }
  query = query.order('id', { ascending: true })

  const from = (Math.max(page, 1) - 1) * pageSize
  const { data, error, count } = await query.range(from, from + pageSize - 1)
  if (error) {
    if (errorCode(error) === 'PGRST103') return { leads: [], total: 0, outOfRange: true }
    throw error
  }
  return { leads: data as Lead[], total: count ?? 0, outOfRange: false }
}

/**
 * Tarjetas del tablero: todas las abiertas y las ganadas o perdidas desde `closedSince`.
 * Ordenadas por próximo seguimiento (vencidas primero) y sin fecha al final; sin orden manual.
 */
export async function listBoardLeads(
  organizationId: string,
  pipelineId: string,
  closedSince: Date,
): Promise<Lead[]> {
  const { data, error } = await supabase
    .from('lead_list')
    .select(LEAD_COLUMNS)
    .eq('organization_id', organizationId)
    .eq('pipeline_id', pipelineId)
    .is('deleted_at', null)
    .or(`status.eq.open,closed_at.gte.${quoted(closedSince.toISOString())}`)
    .order('next_follow_up_at', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(1000)
  if (error) throw error
  return data as Lead[]
}

/** Una oportunidad del negocio, o null si no existe o no se puede ver (p. ej. un member y una borrada). */
export async function getLead(organizationId: string, leadId: string): Promise<Lead | null> {
  const { data, error } = await supabase
    .from('lead_list')
    .select(LEAD_COLUMNS)
    .eq('organization_id', organizationId)
    .eq('id', leadId)
    .maybeSingle()
  if (error) {
    if (errorCode(error) === '22P02') return null
    throw error
  }
  return data as Lead | null
}

/** Oportunidades (no borradas) de un contacto, para su ficha. */
export async function listContactLeads(organizationId: string, contactId: string): Promise<Lead[]> {
  const { data, error } = await supabase
    .from('lead_list')
    .select(LEAD_COLUMNS)
    .eq('organization_id', organizationId)
    .eq('contact_id', contactId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw error
  return data as Lead[]
}

/** Crea la oportunidad. Con el mismo `requestId` (envío repetido) devuelve la que ya se creó. */
export async function createLead(
  organizationId: string,
  pipelineId: string,
  values: LeadWrite,
  requestId: string = newRequestId(),
): Promise<string> {
  return insertOnce(
    async () => {
      const { data, error } = await supabase
        .from('leads')
        .insert({
          organization_id: organizationId,
          pipeline_id: pipelineId,
          ...values,
          request_id: requestId,
        })
        .select('id')
        .single()
      if (error) throw error
      return data.id
    },
    async () => {
      const { data, error } = await supabase
        .from('leads')
        .select('id')
        .eq('organization_id', organizationId)
        .eq('request_id', requestId)
        .maybeSingle()
      if (error) throw error
      return data?.id ?? null
    },
  )
}

export async function updateLead(
  organizationId: string,
  leadId: string,
  values: Partial<LeadWrite>,
): Promise<void> {
  const { data, error } = await supabase
    .from('leads')
    .update(values)
    .eq('organization_id', organizationId)
    .eq('id', leadId)
    .is('deleted_at', null)
    .select('id')
  if (error) throw error
  if (data.length === 0) throw new NotAvailableError('Esta oportunidad ya no está disponible.')
}

/** Cambia la etapa. La base pone status y closed_at y registra el cambio en el historial. */
export async function moveLeadToStage(
  organizationId: string,
  leadId: string,
  stageId: string,
  lostReason: string | null = null,
): Promise<void> {
  await updateLead(organizationId, leadId, { stage_id: stageId, lost_reason: lostReason })
}

/** Manda la oportunidad a la papelera. Solo Owner y Admin: con un member la base responde 42501. */
export async function softDeleteLead(organizationId: string, leadId: string): Promise<void> {
  const { data, error } = await supabase
    .from('leads')
    .update({ deleted_at: new Date().toISOString() })
    .eq('organization_id', organizationId)
    .eq('id', leadId)
    .is('deleted_at', null)
    .select('id')
  if (error) throw error
  if (data.length === 0) throw new NotAvailableError('Esta oportunidad ya no está disponible.')
}

export async function restoreLead(organizationId: string, leadId: string): Promise<void> {
  const { data, error } = await supabase
    .from('leads')
    .update({ deleted_at: null })
    .eq('organization_id', organizationId)
    .eq('id', leadId)
    .not('deleted_at', 'is', null)
    .select('id')
  if (error) throw error
  if (data.length === 0) throw new NotAvailableError('Esta oportunidad ya no está en la papelera.')
}

// ── Para el formulario ──────────────────────────────────────────────────────

export type ContactOption = { id: string; display_name: string; company_name: string | null }

/** Contactos activos para elegir en el formulario (los 8 más recientes, o los que coinciden). */
export async function searchContactOptions(
  organizationId: string,
  search: string,
): Promise<ContactOption[]> {
  // RPC por POST (search_contacts): el término no viaja en la URL (SECURITY.md §8, S9-4).
  const term = normalizeSearchTerm(search)
  let query = supabase
    .rpc('search_contacts', { p_organization_id: organizationId, p_search: term ?? undefined })
    .select('id, display_name, company_name')
    .is('deleted_at', null)
  if (term) query = query.order('display_name')
  else query = query.order('created_at', { ascending: false })
  const { data, error } = await query.limit(8)
  if (error) throw error
  return data.map((row) => ({ ...row, display_name: row.display_name ?? '' }))
}

export async function getContactOption(
  organizationId: string,
  contactId: string,
): Promise<ContactOption | null> {
  const { data, error } = await supabase
    .from('contacts')
    .select('id, display_name, company_name')
    .eq('organization_id', organizationId)
    .eq('id', contactId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) {
    if (errorCode(error) === '22P02') return null
    throw error
  }
  return data ? { ...data, display_name: data.display_name ?? '' } : null
}

/** Días que el negocio propone para el próximo seguimiento (organization_settings). */
export async function getFollowUpDefaultDays(organizationId: string): Promise<number> {
  const { data, error } = await supabase
    .from('organization_settings')
    .select('follow_up_default_days')
    .eq('organization_id', organizationId)
    .maybeSingle()
  if (error) throw error
  return data?.follow_up_default_days ?? 3
}
