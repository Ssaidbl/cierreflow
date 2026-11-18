// Catálogos de tareas. Los valores coinciden con los checks de public.tasks.

export const TASK_PRIORITIES = {
  high: 'Alta',
  normal: 'Normal',
  low: 'Baja',
} as const

export type TaskPriority = keyof typeof TASK_PRIORITIES

export const TASK_STATUSES = {
  pending: 'Pendiente',
  done: 'Completada',
  cancelled: 'Cancelada',
} as const

export type TaskStatus = keyof typeof TASK_STATUSES

/** Vistas de la pantalla de tareas (el valor va en la URL: ?vista=). */
export const TASK_VIEWS = {
  mias: 'Mis tareas',
  vencidas: 'Vencidas',
  proximas: 'Próximas',
  completadas: 'Completadas',
} as const

export type TaskView = keyof typeof TASK_VIEWS

export const TASKS_PAGE_SIZE = 25

/** "Próximas": vencen desde ahora hasta el final del día que está a estos días de hoy (hora del negocio). */
export const UPCOMING_DAYS = 7

export function isTaskPriority(value: string | null): value is TaskPriority {
  return value !== null && value in TASK_PRIORITIES
}

export function isTaskView(value: string | null): value is TaskView {
  return value !== null && value in TASK_VIEWS
}
