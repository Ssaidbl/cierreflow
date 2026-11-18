import { errorCode, NotAvailableError, toUserMessage } from '@/lib/errors'

function messageOf(error: unknown): string {
  return typeof error === 'object' && error !== null && 'message' in error
    ? String(error.message)
    : ''
}

/** Mensaje claro para errores al guardar, completar o borrar una tarea. */
export function taskErrorMessage(error: unknown): string {
  if (error instanceof NotAvailableError) return error.message
  const code = errorCode(error)
  const message = messageOf(error)
  if (code === '23503') {
    if (message.includes('task_assignments_member_fk')) {
      return 'Alguna de las personas responsables ya no es parte de tu equipo. Elige a alguien más.'
    }
    if (message.includes('tasks_contact_fk') || message.includes('tasks_lead_fk')) {
      return 'El contacto o la oportunidad de esta tarea ya no existe.'
    }
  }
  if (code === '42501' && message.includes('row-level security')) {
    return 'No puedes guardar esta tarea: el contacto o la oportunidad ya no está disponible, o no tienes permiso.'
  }
  return toUserMessage(error)
}
