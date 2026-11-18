import type { ActivityType } from '@/features/activities/catalogs'
import type { ActivityWrite } from '@/features/activities/schemas'
import { NotAvailableError } from '@/lib/errors'
import { supabase } from '@/lib/supabase'

// Historial (notas, llamadas, visitas… y cambios de etapa) de un contacto o de una oportunidad. Una actividad
// pertenece a uno de los dos (check activities_target_check). La RLS decide qué se ve y quién edita o borra.

export type ActivityTarget = { kind: 'contact' | 'lead'; id: string }

/** Datos que la base guarda en un cambio de etapa (trigger private.log_stage_change). */
export type StageChangeMetadata = {
  from_stage_name?: string
  to_stage_name?: string
  to_stage_type?: 'open' | 'won' | 'lost'
}

export type Activity = {
  id: string
  type: ActivityType | 'stage_change'
  body: string | null
  occurred_at: string
  metadata: StageChangeMetadata
  created_by: string | null
  created_at: string
  updated_at: string
}

const ACTIVITY_COLUMNS = 'id, type, body, occurred_at, metadata, created_by, created_at, updated_at'

const targetColumn = (target: ActivityTarget) =>
  target.kind === 'contact' ? 'contact_id' : 'lead_id'

export async function listActivities(
  organizationId: string,
  target: ActivityTarget,
): Promise<Activity[]> {
  const { data, error } = await supabase
    .from('activities')
    .select(ACTIVITY_COLUMNS)
    .eq('organization_id', organizationId)
    .eq(targetColumn(target), target.id)
    .order('occurred_at', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw error
  return data as Activity[]
}

export async function createActivity(
  organizationId: string,
  target: ActivityTarget,
  values: ActivityWrite,
): Promise<void> {
  const { error } = await supabase.from('activities').insert({
    organization_id: organizationId,
    [targetColumn(target)]: target.id,
    ...values,
  })
  if (error) throw error
}

/** Solo el autor edita (la RLS filtra las demás: 0 filas). */
export async function updateActivity(
  organizationId: string,
  activityId: string,
  values: ActivityWrite,
): Promise<void> {
  const { data, error } = await supabase
    .from('activities')
    .update(values)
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
