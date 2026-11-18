import type { OrganizationRole } from '@/features/organizations/catalogs'
import type { InvitationValues } from '@/features/team/schemas'
import { NotAvailableError } from '@/lib/errors'
import { supabase } from '@/lib/supabase'

// Equipo e invitaciones con supabase-js y la sesión del usuario. La base decide quién puede qué:
// RLS de organization_members / organization_invitations y las RPC change_member_role, transfer_ownership,
// create_invitation, get_invitation y accept_invitation. El límite de usuarios del plan lo aplica un trigger.

export type Invitation = {
  id: string
  email: string
  role: Exclude<OrganizationRole, 'owner'>
  invitedBy: string | null
  expiresAt: string
  createdAt: string
}

/** Invitaciones sin aceptar ni cancelar (vigentes y vencidas). Solo Owner/Admin las ven (RLS). */
export async function listPendingInvitations(organizationId: string): Promise<Invitation[]> {
  // Columnas explícitas: no hay privilegio de SELECT sobre token_hash, así que `*` fallaría.
  const { data, error } = await supabase
    .from('organization_invitations')
    .select('id, email, role, invited_by, expires_at, created_at')
    .eq('organization_id', organizationId)
    .is('accepted_at', null)
    .is('revoked_at', null)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role as Invitation['role'],
    invitedBy: row.invited_by,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  }))
}

export function isInvitationExpired(invitation: Pick<Invitation, 'expiresAt'>, now = new Date()) {
  return new Date(invitation.expiresAt).getTime() <= now.getTime()
}

export type MemberCapacity = {
  /** null = sin límite. */
  limit: number | null
  members: number
  /** Invitaciones vigentes (sin aceptar, sin cancelar y sin vencer): ocupan lugar. */
  pending: number
}

/** Lugares del plan: miembros + invitaciones vigentes contra max_members (como el trigger de la base). */
export async function getMemberCapacity(organizationId: string): Promise<MemberCapacity> {
  const now = new Date().toISOString()
  const [subscription, members, pending] = await Promise.all([
    supabase
      .from('organization_subscriptions')
      .select('plan:plans(max_members)')
      .eq('organization_id', organizationId)
      .maybeSingle(),
    supabase
      .from('organization_members')
      .select('user_id', { count: 'exact', head: true })
      .eq('organization_id', organizationId),
    supabase
      .from('organization_invitations')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .gt('expires_at', now),
  ])
  if (subscription.error) throw subscription.error
  if (members.error) throw members.error
  if (pending.error) throw pending.error
  return {
    limit: subscription.data?.plan.max_members ?? null,
    members: members.count ?? 0,
    pending: pending.count ?? 0,
  }
}

export function hasFreeSeat(capacity: MemberCapacity): boolean {
  return capacity.limit === null || capacity.members + capacity.pending < capacity.limit
}

/** Crea la invitación y devuelve el token UNA sola vez (en la base solo queda su hash). */
export async function createInvitation(
  organizationId: string,
  values: InvitationValues,
): Promise<string> {
  const { data, error } = await supabase.rpc('create_invitation', {
    p_organization_id: organizationId,
    p_email: values.email,
    p_role: values.role,
  })
  if (error) throw error
  return data
}

export async function revokeInvitation(organizationId: string, invitationId: string) {
  const { data, error } = await supabase
    .from('organization_invitations')
    .update({ revoked_at: new Date().toISOString() })
    .eq('organization_id', organizationId)
    .eq('id', invitationId)
    .is('accepted_at', null)
    .is('revoked_at', null)
    .select('id')
  if (error) throw error
  if (data.length === 0) {
    throw new NotAvailableError('Esta invitación ya no está pendiente. Recarga la página.')
  }
}

export async function changeMemberRole(
  organizationId: string,
  userId: string,
  role: Exclude<OrganizationRole, 'owner'>,
) {
  const { error } = await supabase.rpc('change_member_role', {
    p_organization_id: organizationId,
    p_user_id: userId,
    p_role: role,
  })
  if (error) throw error
}

export async function transferOwnership(organizationId: string, newOwnerId: string) {
  const { error } = await supabase.rpc('transfer_ownership', {
    p_organization_id: organizationId,
    p_new_owner_id: newOwnerId,
  })
  if (error) throw error
}

/** Quita a alguien del equipo, o a uno mismo ("Salir del negocio"). La RLS y los triggers deciden. */
export async function removeMember(organizationId: string, userId: string) {
  const { error, count } = await supabase
    .from('organization_members')
    .delete({ count: 'exact' })
    .eq('organization_id', organizationId)
    .eq('user_id', userId)
  if (error) throw error
  if (!count) {
    throw new NotAvailableError(
      'Esa persona ya no está en el equipo o no tienes permiso para quitarla.',
    )
  }
}

export type InvitationPreview = {
  organizationName: string
  role: Exclude<OrganizationRole, 'owner'>
  expiresAt: string
}

/** "Te invitaron a…": con un token vigente, solo el nombre del negocio, el rol y la vigencia. */
export async function getInvitationPreview(token: string): Promise<InvitationPreview | null> {
  const { data, error } = await supabase.rpc('get_invitation', { p_token: token })
  if (error) throw error
  const row = data[0]
  if (!row) return null
  return {
    organizationName: row.organization_name,
    role: row.role as InvitationPreview['role'],
    expiresAt: row.expires_at,
  }
}

/** Acepta la invitación con la cuenta actual; devuelve el id del negocio. */
export async function acceptInvitation(token: string): Promise<string> {
  const { data, error } = await supabase.rpc('accept_invitation', { p_token: token })
  if (error) throw error
  return data
}
