import type { OrganizationRole } from '@/features/organizations/catalogs'

// Matriz de roles de CLAUDE.md para el equipo. Solo decide qué botones se muestran: la base de datos vuelve a
// verificar cada acción (RLS de organization_members y organization_invitations, change_member_role,
// transfer_ownership y ensure_owner_remains).

/** Owner y Admin invitan; un member no. */
export function canInvite(role: OrganizationRole): boolean {
  return role === 'owner' || role === 'admin'
}

/** El owner invita como admin o member; un admin solo como member. */
export function invitableRoles(role: OrganizationRole): Exclude<OrganizationRole, 'owner'>[] {
  if (role === 'owner') return ['admin', 'member']
  if (role === 'admin') return ['member']
  return []
}

/** Solo el owner cambia roles y transfiere la propiedad (nunca sobre sí mismo). */
export function canManageRoles(actor: OrganizationRole, target: OrganizationRole): boolean {
  return actor === 'owner' && target !== 'owner'
}

/** El owner quita a admins y members; un admin solo a members. Para uno mismo se usa "Salir". */
export function canRemove(
  actor: OrganizationRole,
  target: OrganizationRole,
  isSelf: boolean,
): boolean {
  if (isSelf || target === 'owner') return false
  if (actor === 'owner') return true
  return actor === 'admin' && target === 'member'
}

/** Cualquiera puede salir, excepto el owner (primero transfiere la propiedad). */
export function canLeave(role: OrganizationRole): boolean {
  return role !== 'owner'
}

/** Configuración del negocio, embudo, plan y bitácora: Owner y Admin. */
export function canManageSettings(role: OrganizationRole): boolean {
  return role === 'owner' || role === 'admin'
}
