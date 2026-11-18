import type { ActivityType, ContactSort, ContactSource } from '@/features/contacts/catalogs'
import { CONTACTS_PAGE_SIZE } from '@/features/contacts/catalogs'
import { NotAvailableError } from '@/features/contacts/errors'
import type { ActivityFormValues, ContactWrite } from '@/features/contacts/schemas'
import { normalizeSearchTerm } from '@/features/contacts/search'
import type { OrganizationRole } from '@/features/organizations/catalogs'
import { errorCode } from '@/lib/errors'
import { supabase } from '@/lib/supabase'

// Acceso a datos de contactos con supabase-js y la sesión del usuario: la RLS decide qué se ve y qué se
// puede cambiar (CLAUDE.md, "Quién habla con la base de datos"). Cada consulta filtra además por el negocio
// de la URL, que la RLS vuelve a verificar.

const CONTACT_COLUMNS =
  'id, organization_id, first_name, last_name, display_name, email, phone, company_name, job_title, source, notes, owner_id, created_by, created_at, updated_at, deleted_at, deleted_by'

export type Contact = {
  id: string
  organization_id: string
  first_name: string
  last_name: string | null
  display_name: string
  email: string | null
  phone: string | null
  company_name: string | null
  job_title: string | null
  source: ContactSource | null
  notes: string | null
  owner_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
  deleted_by: string | null
}

export type ContactListParams = {
  organizationId: string
  search?: string
  source?: ContactSource | 'none'
  /** id del responsable, o 'none' para los que no tienen. */
  ownerId?: string
  sort?: ContactSort
  page?: number
  pageSize?: number
  /** true = papelera (solo Owner y Admin; para un member la RLS devuelve 0 filas). */
  trash?: boolean
}

export type ContactListResult = { contacts: Contact[]; total: number; outOfRange: boolean }

export async function listContacts({
  organizationId,
  search,
  source,
  ownerId,
  sort = 'recientes',
  page = 1,
  pageSize = CONTACTS_PAGE_SIZE,
  trash = false,
}: ContactListParams): Promise<ContactListResult> {
  let query = supabase
    .from('contacts')
    .select(CONTACT_COLUMNS, { count: 'exact' })
    .eq('organization_id', organizationId)

  query = trash ? query.not('deleted_at', 'is', null) : query.is('deleted_at', null)

  const term = search ? normalizeSearchTerm(search) : null
  if (term) query = query.ilike('search_text', `%${term}%`)
  if (source === 'none') query = query.is('source', null)
  else if (source) query = query.eq('source', source)
  if (ownerId === 'none') query = query.is('owner_id', null)
  else if (ownerId) query = query.eq('owner_id', ownerId)

  if (trash) query = query.order('deleted_at', { ascending: false })
  else if (sort === 'nombre') query = query.order('display_name', { ascending: true })
  else query = query.order('created_at', { ascending: sort === 'antiguos' })
  query = query.order('id', { ascending: true })

  const from = (Math.max(page, 1) - 1) * pageSize
  const { data, error, count } = await query.range(from, from + pageSize - 1)
  if (error) {
    // Página fuera de rango (p. ej. después de borrar el último de la página): la interfaz vuelve a la 1.
    if (errorCode(error) === 'PGRST103') return { contacts: [], total: 0, outOfRange: true }
    throw error
  }
  return { contacts: data as Contact[], total: count ?? 0, outOfRange: false }
}

/** Un contacto del negocio, o null si no existe o no se puede ver (p. ej. un member y un contacto borrado). */
export async function getContact(
  organizationId: string,
  contactId: string,
): Promise<Contact | null> {
  const { data, error } = await supabase
    .from('contacts')
    .select(CONTACT_COLUMNS)
    .eq('organization_id', organizationId)
    .eq('id', contactId)
    .maybeSingle()
  if (error) {
    // Un id que no es uuid (URL editada a mano) es "no encontrado", no un error.
    if (errorCode(error) === '22P02') return null
    throw error
  }
  return data as Contact | null
}

export type DuplicateMatch = {
  id: string
  display_name: string
  email: string | null
  phone: string | null
  reason: 'email' | 'phone' | 'name'
}

/**
 * Contactos activos que parecen el mismo: mismo correo (minúsculas), mismo teléfono (E.164) o mismo nombre.
 * Correo y teléfono repetidos los rechaza la base (índice único); el nombre solo es un aviso.
 */
export async function findDuplicates(
  organizationId: string,
  keys: { email: string | null; phone: string | null; displayName: string | null },
  excludeId?: string,
): Promise<DuplicateMatch[]> {
  const base = () => {
    let query = supabase
      .from('contacts')
      .select('id, display_name, email, phone')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .limit(3)
    if (excludeId) query = query.neq('id', excludeId)
    return query
  }
  // Consultas separadas (sin `or`): ningún valor capturado se interpreta como sintaxis de filtro.
  const checks: [DuplicateMatch['reason'], ReturnType<typeof base> | null][] = [
    ['email', keys.email ? base().eq('email_normalized', keys.email) : null],
    ['phone', keys.phone ? base().eq('phone', keys.phone) : null],
    [
      'name',
      keys.displayName
        ? base().ilike('display_name', keys.displayName.replace(/[%_*\\]/g, ''))
        : null,
    ],
  ]
  const matches: DuplicateMatch[] = []
  for (const [reason, query] of checks) {
    if (!query) continue
    const { data, error } = await query
    if (error) throw error
    for (const row of data) {
      if (!matches.some((match) => match.id === row.id)) {
        matches.push({ ...row, display_name: row.display_name ?? '', reason })
      }
    }
  }
  return matches
}

export async function createContact(organizationId: string, values: ContactWrite): Promise<string> {
  const { data, error } = await supabase
    .from('contacts')
    .insert({ organization_id: organizationId, ...values })
    .select('id')
    .single()
  if (error) throw error
  return data.id
}

export async function updateContact(
  organizationId: string,
  contactId: string,
  values: ContactWrite,
): Promise<void> {
  const { data, error } = await supabase
    .from('contacts')
    .update(values)
    .eq('organization_id', organizationId)
    .eq('id', contactId)
    .is('deleted_at', null)
    .select('id')
  if (error) throw error
  if (data.length === 0) throw new NotAvailableError('Este contacto ya no está disponible.')
}

/** Manda el contacto a la papelera. Solo Owner y Admin: con un member la base responde 42501. */
export async function softDeleteContact(organizationId: string, contactId: string): Promise<void> {
  const { data, error } = await supabase
    .from('contacts')
    // La base reemplaza la fecha por now() y registra quién borró (trigger set_deleted_by).
    .update({ deleted_at: new Date().toISOString() })
    .eq('organization_id', organizationId)
    .eq('id', contactId)
    .is('deleted_at', null)
    .select('id')
  if (error) throw error
  if (data.length === 0) throw new NotAvailableError('Este contacto ya no está disponible.')
}

export async function restoreContact(organizationId: string, contactId: string): Promise<void> {
  const { data, error } = await supabase
    .from('contacts')
    .update({ deleted_at: null })
    .eq('organization_id', organizationId)
    .eq('id', contactId)
    .not('deleted_at', 'is', null)
    .select('id')
  if (error) throw error
  if (data.length === 0) throw new NotAvailableError('Este contacto ya no está en la papelera.')
}

// ── Equipo (para elegir responsable y mostrar autores) ─────────────────────

export type TeamMember = {
  userId: string
  role: OrganizationRole
  fullName: string | null
  email: string
}

export async function listTeamMembers(organizationId: string): Promise<TeamMember[]> {
  const { data, error } = await supabase
    .from('organization_members')
    .select('user_id, role, profile:profiles!organization_members_user_id_fkey(full_name, email)')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data.map((row) => ({
    userId: row.user_id,
    role: row.role as OrganizationRole,
    fullName: row.profile.full_name,
    email: row.profile.email,
  }))
}

// ── Actividades (notas e historial) ─────────────────────────────────────────

export type Activity = {
  id: string
  type: ActivityType | 'stage_change'
  body: string | null
  occurred_at: string
  created_by: string | null
  created_at: string
  updated_at: string
}

const ACTIVITY_COLUMNS = 'id, type, body, occurred_at, created_by, created_at, updated_at'

export async function listActivities(
  organizationId: string,
  contactId: string,
): Promise<Activity[]> {
  const { data, error } = await supabase
    .from('activities')
    .select(ACTIVITY_COLUMNS)
    .eq('organization_id', organizationId)
    .eq('contact_id', contactId)
    .order('occurred_at', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw error
  return data as Activity[]
}

export async function createActivity(
  organizationId: string,
  contactId: string,
  values: ActivityFormValues,
): Promise<void> {
  const { error } = await supabase.from('activities').insert({
    organization_id: organizationId,
    contact_id: contactId,
    type: values.type,
    body: values.body || null,
  })
  if (error) throw error
}

/** Solo el autor edita (la RLS filtra las demás: 0 filas). */
export async function updateActivity(
  organizationId: string,
  activityId: string,
  values: ActivityFormValues,
): Promise<void> {
  const { data, error } = await supabase
    .from('activities')
    .update({ type: values.type, body: values.body || null })
    .eq('organization_id', organizationId)
    .eq('id', activityId)
    .select('id')
  if (error) throw error
  if (data.length === 0) {
    throw new NotAvailableError('Solo quien escribió este registro puede editarlo.')
  }
}

/** Borran el autor, Owner o Admin (la RLS filtra las demás: 0 filas). */
export async function deleteActivity(organizationId: string, activityId: string): Promise<void> {
  const { data, error } = await supabase
    .from('activities')
    .delete()
    .eq('organization_id', organizationId)
    .eq('id', activityId)
    .select('id')
  if (error) throw error
  if (data.length === 0) {
    throw new NotAvailableError('No tienes permiso para borrar este registro o ya no existe.')
  }
}
