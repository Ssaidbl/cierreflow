import { UPCOMING_DAYS, type TaskStatus } from '@/features/tasks/catalogs'
import { businessTimeZone, dayKeyInZone, startOfDayInZone } from '@/lib/datetime'

// Definiciones de negocio de las tareas (CLAUDE.md, "Definiciones de negocio"), con las fechas en la zona
// horaria del negocio. Las consultas de src/features/tasks/api.ts usan los mismos límites.

export type TaskTiming = { status: TaskStatus; due_at: string | null }

/** Vencida: pendiente y con fecha de vencimiento anterior a ahora. */
export function isOverdueTask(task: TaskTiming, now = new Date()): boolean {
  return (
    task.status === 'pending' &&
    task.due_at !== null &&
    new Date(task.due_at).getTime() < now.getTime()
  )
}

/** Fin (exclusivo) del periodo de "Próximas": las 00:00 del día siguiente al último día del periodo. */
export function upcomingWindowEnd(
  now = new Date(),
  days = UPCOMING_DAYS,
  timeZone = businessTimeZone(),
): Date {
  return startOfDayInZone(now, days + 1, timeZone)
}

/** Próxima: pendiente y vence desde ahora hasta el final del día que está a `days` días de hoy. */
export function isUpcomingTask(
  task: TaskTiming,
  now = new Date(),
  days = UPCOMING_DAYS,
  timeZone = businessTimeZone(),
): boolean {
  if (task.status !== 'pending' || task.due_at === null) return false
  const due = new Date(task.due_at).getTime()
  return due >= now.getTime() && due < upcomingWindowEnd(now, days, timeZone).getTime()
}

/** Vence hoy (día calendario del negocio), aunque ya haya pasado la hora. */
export function isDueToday(
  task: TaskTiming,
  now = new Date(),
  timeZone = businessTimeZone(),
): boolean {
  return (
    task.status === 'pending' &&
    task.due_at !== null &&
    dayKeyInZone(new Date(task.due_at), timeZone) === dayKeyInZone(now, timeZone)
  )
}

export type DueState = 'closed' | 'none' | 'overdue' | 'today' | 'upcoming' | 'later'

/** Cómo mostrar la fecha de vencimiento de una tarea. */
export function dueState(
  task: TaskTiming,
  now = new Date(),
  timeZone = businessTimeZone(),
): DueState {
  if (task.status !== 'pending') return 'closed'
  if (task.due_at === null) return 'none'
  if (isOverdueTask(task, now)) return 'overdue'
  if (isDueToday(task, now, timeZone)) return 'today'
  if (isUpcomingTask(task, now, UPCOMING_DAYS, timeZone)) return 'upcoming'
  return 'later'
}

type SortableTask = TaskTiming & { id: string; created_at: string; completed_at: string | null }

/** Pendientes primero (por vencimiento, sin fecha al final) y luego las cerradas (la más reciente arriba). */
export function compareTasks(a: SortableTask, b: SortableTask): number {
  const aOpen = a.status === 'pending'
  const bOpen = b.status === 'pending'
  if (aOpen !== bOpen) return aOpen ? -1 : 1
  if (aOpen) {
    if (a.due_at !== b.due_at) {
      if (a.due_at === null) return 1
      if (b.due_at === null) return -1
      const diff = new Date(a.due_at).getTime() - new Date(b.due_at).getTime()
      if (diff !== 0) return diff
    }
  } else {
    const diff =
      new Date(b.completed_at ?? b.created_at).getTime() -
      new Date(a.completed_at ?? a.created_at).getTime()
    if (diff !== 0) return diff
  }
  const created = new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  return created !== 0 ? created : a.id.localeCompare(b.id)
}
