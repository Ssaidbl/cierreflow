import {
  TASKS_PAGE_SIZE,
  type TaskPriority,
  type TaskStatus,
  type TaskView,
} from '@/features/tasks/catalogs'
import { upcomingWindowEnd } from '@/features/tasks/rules'
import type { TaskWrite } from '@/features/tasks/schemas'
import { errorCode, NotAvailableError } from '@/lib/errors'
import { newRequestId } from '@/lib/idempotency'
import { supabase } from '@/lib/supabase'

// Acceso a datos de tareas con supabase-js y la sesión del usuario: la RLS decide qué se ve y qué se puede
// cambiar. Las lecturas usan la vista task_list (security_invoker: misma RLS que tasks), que agrega el contacto,
// la oportunidad y los responsables, y oculta las tareas de algo en la papelera. Crear y editar usan las RPC
// create_task / update_task (security invoker) para guardar la tarea y sus responsables en una sola operación.

export type Task = {
  id: string
  organization_id: string
  title: string
  description: string | null
  due_at: string | null
  status: TaskStatus
  priority: TaskPriority
  completed_at: string | null
  completed_by: string | null
  contact_id: string | null
  lead_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  /** El contacto ligado, o el de la oportunidad ligada. */
  related_contact_id: string | null
  contact_name: string | null
  lead_title: string | null
  assignee_ids: string[]
  /** Teléfono (E.164) y nombre del contacto relacionado, para escribirle por WhatsApp. */
  contact_phone: string | null
  contact_first_name: string | null
}

const TASK_COLUMNS =
  'id, organization_id, title, description, due_at, status, priority, completed_at, completed_by, contact_id, lead_id, created_by, created_at, updated_at, related_contact_id, contact_name, lead_title, assignee_ids, contact_phone, contact_first_name'

/** A qué está ligada una tarea. */
export type TaskTarget = { kind: 'lead'; id: string } | { kind: 'contact'; id: string }

export type TaskListParams = {
  organizationId: string
  view: TaskView
  /** Quien consulta: "Mis tareas" son las pendientes asignadas a esta persona. */
  userId: string
  /** Filtro por responsable (no aplica en "Mis tareas"): id, o 'none' para las que no tienen. */
  assigneeId?: string
  priority?: TaskPriority
  page?: number
  pageSize?: number
  /** "Ahora" para vencidas y próximas (se fija en la interfaz para no cambiar la consulta en cada render). */
  now?: Date
}

export type TaskListResult = { tasks: Task[]; total: number; outOfRange: boolean }

export async function listTasks({
  organizationId,
  view,
  userId,
  assigneeId,
  priority,
  page = 1,
  pageSize = TASKS_PAGE_SIZE,
  now = new Date(),
}: TaskListParams): Promise<TaskListResult> {
  let query = supabase
    .from('task_list')
    .select(TASK_COLUMNS, { count: 'exact' })
    .eq('organization_id', organizationId)

  const nowIso = now.toISOString()
  if (view === 'completadas') {
    query = query.eq('status', 'done')
  } else {
    query = query.eq('status', 'pending')
    if (view === 'vencidas') query = query.lt('due_at', nowIso)
    if (view === 'proximas') {
      query = query.gte('due_at', nowIso).lt('due_at', upcomingWindowEnd(now).toISOString())
    }
  }

  if (view === 'mias') query = query.contains('assignee_ids', [userId])
  else if (assigneeId === 'none') query = query.filter('assignee_ids', 'eq', '{}')
  else if (assigneeId) query = query.contains('assignee_ids', [assigneeId])
  if (priority) query = query.eq('priority', priority)

  if (view === 'completadas') query = query.order('completed_at', { ascending: false })
  else query = query.order('due_at', { ascending: true, nullsFirst: false })
  query = query.order('created_at', { ascending: true }).order('id', { ascending: true })

  const from = (Math.max(page, 1) - 1) * pageSize
  const { data, error, count } = await query.range(from, from + pageSize - 1)
  if (error) {
    if (errorCode(error) === 'PGRST103') return { tasks: [], total: 0, outOfRange: true }
    throw error
  }
  return { tasks: data as Task[], total: count ?? 0, outOfRange: false }
}

/** Tareas de una oportunidad, o de un contacto (las suyas y las de sus oportunidades). */
export async function listTargetTasks(organizationId: string, target: TaskTarget): Promise<Task[]> {
  let query = supabase.from('task_list').select(TASK_COLUMNS).eq('organization_id', organizationId)
  query =
    target.kind === 'lead'
      ? query.eq('lead_id', target.id)
      : query.eq('related_contact_id', target.id)
  const { data, error } = await query.order('created_at', { ascending: false }).limit(200)
  if (error) throw error
  return data as Task[]
}

/** Tareas vencidas del negocio (para "Seguimientos pendientes"), las más atrasadas primero. */
export async function listOverdueTasks(
  organizationId: string,
  now: Date,
  assigneeId?: string,
  limit = 100,
): Promise<{ tasks: Task[]; total: number }> {
  let query = supabase
    .from('task_list')
    .select(TASK_COLUMNS, { count: 'exact' })
    .eq('organization_id', organizationId)
    .eq('status', 'pending')
    .lt('due_at', now.toISOString())
  if (assigneeId === 'none') query = query.filter('assignee_ids', 'eq', '{}')
  else if (assigneeId) query = query.contains('assignee_ids', [assigneeId])
  const { data, error, count } = await query
    .order('due_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(limit)
  if (error) throw error
  return { tasks: data as Task[], total: count ?? 0 }
}

/** Cuántas tareas vencidas hay en el negocio. */
export async function countOverdueTasks(organizationId: string, now = new Date()): Promise<number> {
  const { count, error } = await supabase
    .from('task_list')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', organizationId)
    .eq('status', 'pending')
    .lt('due_at', now.toISOString())
  if (error) throw error
  return count ?? 0
}

export async function createTask(
  organizationId: string,
  values: TaskWrite,
  target: TaskTarget | null,
  requestId: string = newRequestId(),
): Promise<string> {
  // Con el mismo requestId (envío repetido), la RPC devuelve la tarea que ya se creó.
  const { data, error } = await supabase.rpc('create_task', {
    p_organization_id: organizationId,
    p_title: values.title,
    p_description: values.description ?? undefined,
    p_due_at: values.due_at ?? undefined,
    p_priority: values.priority,
    p_contact_id: target?.kind === 'contact' ? target.id : undefined,
    p_lead_id: target?.kind === 'lead' ? target.id : undefined,
    p_assignee_ids: values.assignee_ids,
    p_request_id: requestId,
  })
  if (error) throw error
  return data
}

export async function updateTask(taskId: string, values: TaskWrite): Promise<void> {
  const { error } = await supabase.rpc('update_task', {
    p_task_id: taskId,
    p_title: values.title,
    p_description: values.description ?? '',
    // La RPC acepta null (sin fecha); los tipos generados no lo reflejan en los argumentos.
    p_due_at: values.due_at as string,
    p_priority: values.priority,
    p_assignee_ids: values.assignee_ids,
  })
  if (error) throw error
}

/** Completar (done) o reabrir (pending). La base pone completed_at y completed_by. */
export async function setTaskStatus(
  organizationId: string,
  taskId: string,
  status: Extract<TaskStatus, 'pending' | 'done'>,
): Promise<void> {
  const { data, error } = await supabase
    .from('tasks')
    .update({ status })
    .eq('organization_id', organizationId)
    .eq('id', taskId)
    .select('id')
  if (error) throw error
  if (data.length === 0) throw new NotAvailableError('Esta tarea ya no está disponible.')
}

/** Borrar (físico). Owner y Admin cualquiera; un member solo las que creó (la RLS lo decide). */
export async function deleteTask(organizationId: string, taskId: string): Promise<void> {
  const { data, error } = await supabase
    .from('tasks')
    .delete()
    .eq('organization_id', organizationId)
    .eq('id', taskId)
    .select('id')
  if (error) throw error
  if (data.length === 0) {
    throw new NotAvailableError(
      'No pudimos eliminar esta tarea: ya no existe o solo puede eliminarla quien la creó, un Admin o el Owner.',
    )
  }
}
