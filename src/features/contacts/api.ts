import type { ContactSort, ContactSource } from '@/features/contacts/catalogs'
import { CONTACTS_PAGE_SIZE } from '@/features/contacts/catalogs'
import type { ContactWrite } from '@/features/contacts/schemas'
import { normalizeSearchTerm } from '@/features/contacts/search'
import { errorCode, NotAvailableError } from '@/lib/errors'
import { insertOnce, newRequestId } from '@/lib/idempotency'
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
  // RPC por POST (search_contacts, security invoker): el término de búsqueda —que puede ser un nombre, un
  // correo o un teléfono— va en el cuerpo, no en la URL que guardan los logs (SECURITY.md §8, S9-4). En la
  // URL solo quedan filtros sin datos personales.
  const term = search ? normalizeSearchTerm(search) : null
  let query = supabase
    .rpc(
      'search_contacts',
      { p_organization_id: organizationId, p_search: term ?? undefined },
      { count: 'exact' },
    )
    .select(CONTACT_COLUMNS)

  query = trash ? query.not('deleted_at', 'is', null) : query.is('deleted_at', null)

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
  if (!keys.email && !keys.phone && !keys.displayName) return []
  // RPC por POST (find_contact_duplicates, security invoker): el correo, el teléfono y el nombre van en el
  // cuerpo de la petición, no en la URL (SECURITY.md §8, S9-4). Se comparan como texto literal.
  const { data, error } = await supabase.rpc('find_contact_duplicates', {
    p_organization_id: organizationId,
    p_email: keys.email ?? undefined,
    p_phone: keys.phone ?? undefined,
    p_display_name: keys.displayName ?? undefined,
    p_exclude_id: excludeId,
  })
  if (error) throw error
  return data.map((row) => ({
    ...row,
    display_name: row.display_name ?? '',
    reason: row.reason as DuplicateMatch['reason'],
  }))
}

/** Crea el contacto. Con el mismo `requestId` (envío repetido) devuelve el que ya se creó, sin duplicarlo. */
export async function createContact(
  organizationId: string,
  values: ContactWrite,
  requestId: string = newRequestId(),
): Promise<string> {
  return insertOnce(
    async () => {
      const { data, error } = await supabase
        .from('contacts')
        .insert({ organization_id: organizationId, ...values, request_id: requestId })
        .select('id')
        .single()
      if (error) throw error
      return data.id
    },
    async () => {
      const { data, error } = await supabase
        .from('contacts')
        .select('id')
        .eq('organization_id', organizationId)
        .eq('request_id', requestId)
        .maybeSingle()
      if (error) throw error
      return data?.id ?? null
    },
  )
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
