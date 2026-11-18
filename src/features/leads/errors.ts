import { errorCode, NotAvailableError, toUserMessage } from '@/lib/errors'

function messageOf(error: unknown): string {
  return typeof error === 'object' && error !== null && 'message' in error
    ? String(error.message)
    : ''
}

/**
 * Mensaje claro para errores al guardar, mover, borrar o restaurar una oportunidad. Los mensajes propios de la
 * base (límite del plan, contacto en la papelera) ya vienen en español y se muestran tal cual (P0001).
 */
export function leadErrorMessage(error: unknown): string {
  if (error instanceof NotAvailableError) return error.message
  if (errorCode(error) === '23503') {
    const message = messageOf(error)
    if (message.includes('leads_owner_fk')) {
      return 'La persona responsable ya no es parte de tu equipo. Elige a alguien más.'
    }
    if (message.includes('leads_stage_fk')) {
      return 'Esa etapa ya no existe en tu embudo. Recarga la página e intenta de nuevo.'
    }
    if (message.includes('leads_contact_fk')) {
      return 'El contacto ya no existe. Elige otro contacto.'
    }
  }
  if (errorCode(error) === '23514' && messageOf(error).includes('value')) {
    return 'El valor estimado no puede ser negativo.'
  }
  return toUserMessage(error)
}
