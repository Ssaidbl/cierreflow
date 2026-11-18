import { useQuery } from '@tanstack/react-query'

import type { OrganizationRole } from '@/features/organizations/catalogs'
import { supabase } from '@/lib/supabase'

// Equipo del negocio: para elegir responsables y mostrar autores en contactos, oportunidades e historial.

export type TeamMember = {
  userId: string
  role: OrganizationRole
  fullName: string | null
  email: string
  /** Desde cuándo está en el negocio. */
  joinedAt: string
}

export async function listTeamMembers(organizationId: string): Promise<TeamMember[]> {
  const { data, error } = await supabase
    .from('organization_members')
    .select(
      'user_id, role, created_at, profile:profiles!organization_members_user_id_fkey(full_name, email)',
    )
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data.map((row) => ({
    userId: row.user_id,
    role: row.role as OrganizationRole,
    fullName: row.profile.full_name,
    email: row.profile.email,
    joinedAt: row.created_at,
  }))
}

export const teamKey = (organizationId: string) => ['team', organizationId] as const

export function useTeamMembers(organizationId: string) {
  return useQuery({
    queryKey: teamKey(organizationId),
    queryFn: () => listTeamMembers(organizationId),
    staleTime: 60_000,
  })
}

/** Nombre (o correo) de alguien del equipo, o null si no está en el equipo. */
export function memberLabel(team: TeamMember[] | undefined, userId: string | null): string | null {
  if (!userId) return null
  const member = team?.find((item) => item.userId === userId)
  return member ? (member.fullName ?? member.email) : null
}

/** Autor de un registro, también cuando ya no está en el equipo o borró su cuenta. */
export function authorName(team: TeamMember[] | undefined, userId: string | null): string {
  if (!userId) return 'Alguien que ya no tiene cuenta'
  return memberLabel(team, userId) ?? 'Alguien que ya no está en el equipo'
}

/** Opciones para un selector de responsable ("Nombre (correo)"). */
export function teamOptions(team: TeamMember[] | undefined) {
  return (team ?? []).map((member) => ({
    value: member.userId,
    label: member.fullName ? `${member.fullName} (${member.email})` : member.email,
  }))
}
