import { z } from 'zod'

import { TASK_PRIORITIES, type TaskPriority } from '@/features/tasks/catalogs'
import { fromDateTimeInputValue, toDateTimeInputValue } from '@/lib/datetime'

// Las mismas reglas que los checks de public.tasks: la base de datos las vuelve a validar.
const MIN_DUE = new Date('2000-01-01T00:00:00Z')

export const taskFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, { error: 'Escribe qué hay que hacer.' })
    .max(200, { error: 'El título puede tener hasta 200 caracteres.' }),
  description: z
    .string()
    .trim()
    .max(5000, { error: 'Los detalles pueden tener hasta 5,000 caracteres.' }),
  dueAt: z
    .string()
    .refine((value) => value === '' || fromDateTimeInputValue(value) !== null, {
      error: 'Escribe una fecha y hora válidas.',
    })
    .refine(
      (value) =>
        value === '' || (fromDateTimeInputValue(value)?.getTime() ?? 0) >= MIN_DUE.getTime(),
      { error: 'Revisa el año de la fecha.' },
    ),
  priority: z.enum(Object.keys(TASK_PRIORITIES) as [TaskPriority, ...TaskPriority[]], {
    error: 'Elige una prioridad.',
  }),
  assigneeIds: z.array(z.uuid()),
})

export type TaskFormValues = z.infer<typeof taskFormSchema>

export function emptyTaskForm(assigneeId: string | null): TaskFormValues {
  return {
    title: '',
    description: '',
    dueAt: '',
    priority: 'normal',
    assigneeIds: assigneeId ? [assigneeId] : [],
  }
}

/** Lo que se manda a create_task / update_task. */
export type TaskWrite = {
  title: string
  description: string | null
  due_at: string | null
  priority: TaskPriority
  assignee_ids: string[]
}

export function toTaskWrite(values: TaskFormValues): TaskWrite {
  return {
    title: values.title,
    description: values.description || null,
    due_at: fromDateTimeInputValue(values.dueAt)?.toISOString() ?? null,
    priority: values.priority,
    assignee_ids: [...new Set(values.assigneeIds)],
  }
}

export function toTaskFormValues(task: {
  title: string
  description: string | null
  due_at: string | null
  priority: TaskPriority
  assignee_ids: string[]
}): TaskFormValues {
  return {
    title: task.title,
    description: task.description ?? '',
    dueAt: task.due_at ? toDateTimeInputValue(new Date(task.due_at)) : '',
    priority: task.priority,
    assigneeIds: task.assignee_ids,
  }
}
