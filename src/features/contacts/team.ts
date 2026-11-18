import type { TeamMember } from '@/features/contacts/api'

/** Nombre (o correo) de alguien del equipo, o null si no está en el equipo. */
export function memberLabel(team: TeamMember[] | undefined, userId: string | null): string | null {
  if (!userId) return null
  const member = team?.find((item) => item.userId === userId)
  return member ? (member.fullName ?? member.email) : null
}
