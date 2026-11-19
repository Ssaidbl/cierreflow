import type { PostgrestError } from '@supabase/supabase-js'

import type { OnboardingProgress } from '@/features/onboarding/rules'
import { supabase } from '@/lib/supabase'

// Cada paso de "Cómo empezar" se marca con los datos reales del negocio: una consulta por paso que solo pide si
// existe al menos una fila (`limit`), con la RLS de quien consulta. La pantalla es para Owner y Admin, que ven
// todo el negocio (también la papelera y las invitaciones).

function present(
  result: { data: unknown[] | null; error: PostgrestError | null },
  atLeast = 1,
): boolean {
  if (result.error) throw result.error
  return (result.data?.length ?? 0) >= atLeast
}

export async function getOnboardingProgress(organizationId: string): Promise<OnboardingProgress> {
  const [contacts, leads, moves, tasks, members, invitations] = await Promise.all([
    supabase.from('contacts').select('id').eq('organization_id', organizationId).limit(1),
    supabase.from('leads').select('id').eq('organization_id', organizationId).limit(1),
    supabase
      .from('activities')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('type', 'stage_change')
      .limit(1),
    supabase.from('tasks').select('id').eq('organization_id', organizationId).limit(1),
    supabase
      .from('organization_members')
      .select('user_id')
      .eq('organization_id', organizationId)
      .limit(2),
    supabase
      .from('organization_invitations')
      .select('id')
      .eq('organization_id', organizationId)
      .is('revoked_at', null)
      .limit(1),
  ])
  return {
    contacts: present(contacts),
    leads: present(leads),
    boardMoves: present(moves),
    tasks: present(tasks),
    // El dueño ya es un miembro: hace falta alguien más, o una invitación que no se canceló.
    team: present(members, 2) || present(invitations),
  }
}
