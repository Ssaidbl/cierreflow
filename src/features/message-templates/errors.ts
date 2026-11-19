import { DUPLICATE_TEMPLATE_NAME } from '@/features/message-templates/schemas'
import { errorCode, NotAvailableError, toUserMessage } from '@/lib/errors'

function messageOf(error: unknown): string {
  return typeof error === 'object' && error !== null && 'message' in error
    ? String(error.message)
    : ''
}

/** El nombre ya lo usa otra plantilla del negocio (sin importar mayúsculas). */
export function isDuplicateTemplateNameError(error: unknown): boolean {
  return errorCode(error) === '23505' && messageOf(error).includes('message_templates_org_name_key')
}

/** Mensaje claro para errores al crear, editar o eliminar una plantilla (el límite de 50 llega como P0001). */
export function messageTemplateErrorMessage(error: unknown): string {
  if (error instanceof NotAvailableError) return error.message
  if (isDuplicateTemplateNameError(error)) return DUPLICATE_TEMPLATE_NAME
  return toUserMessage(error)
}
