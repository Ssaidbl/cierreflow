import type { OrganizationRole } from '@/features/organizations/catalogs'
import {
  toOrganizationDetails,
  type CreateOrganizationValues,
} from '@/features/organizations/schemas'
import { newRequestId } from '@/lib/idempotency'
import { supabase } from '@/lib/supabase'

export type MyOrganization = { id: string; name: string; role: OrganizationRole }

/**
 * Organizaciones del usuario actual. Solo consulta SUS membresías: nunca se pide a la base de datos
 * una organización ajena, así que una URL manipulada no trae datos (y la RLS lo impediría de todos modos).
 */
export async function fetchMyOrganizations(userId: string): Promise<MyOrganization[]> {
  const { data, error } = await supabase
    .from('organization_members')
    .select('role, created_at, organization:organizations!inner(id, name)')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data.map((row) => ({
    id: row.organization.id,
    name: row.organization.name,
    role: row.role as OrganizationRole,
  }))
}

export type CreateOrganizationResult = { organizationId: string; detailsSaved: boolean }

/**
 * Crea el negocio con la RPC create_organization (organización con su giro, membresía owner,
 * configuración, plan free, embudo con las etapas del giro y sus mensajes de WhatsApp, en una
 * transacción). Los datos opcionales se guardan después con un update que la RLS permite al owner.
 */
export async function createOrganization(
  values: CreateOrganizationValues,
  requestId: string = newRequestId(),
): Promise<CreateOrganizationResult> {
  // Con el mismo requestId (envío repetido), la RPC devuelve el negocio que ya se creó.
  const { data: organizationId, error } = await supabase.rpc('create_organization', {
    p_name: values.name,
    p_request_id: requestId,
    p_sector: values.sector,
  })
  if (error) throw error

  const details = toOrganizationDetails(values)
  const hasDetails = Object.values(details).some((value) => value !== null)
  if (!hasDetails) return { organizationId, detailsSaved: true }

  const { error: detailsError } = await supabase
    .from('organizations')
    .update(details)
    .eq('id', organizationId)
  return { organizationId, detailsSaved: !detailsError }
}
