import { errorCode, toUserMessage } from '@/lib/errors'

function messageOf(error: unknown): string {
  return typeof error === 'object' && error !== null && 'message' in error
    ? String(error.message)
    : ''
}

/** Mensaje claro para errores al guardar, borrar o restaurar un contacto. */
export function contactErrorMessage(error: unknown, action: 'save' | 'restore' = 'save'): string {
  if (error instanceof NotAvailableError) return error.message
  if (errorCode(error) === '23505') {
    const message = messageOf(error)
    if (action === 'restore') {
      return 'No se puede restaurar: ya hay otro contacto con el mismo correo o teléfono. Cambia los datos de ese contacto e intenta de nuevo.'
    }
    if (message.includes('contacts_org_email_unique')) {
      return 'Ya existe un contacto con ese correo en tu negocio.'
    }
    if (message.includes('contacts_org_phone_unique')) {
      return 'Ya existe un contacto con ese teléfono en tu negocio.'
    }
  }
  if (errorCode(error) === '23503' && messageOf(error).includes('contacts_owner_fk')) {
    return 'La persona responsable ya no es parte de tu equipo. Elige a alguien más.'
  }
  return toUserMessage(error)
}

/** Una escritura que la RLS filtró (0 filas): el registro ya no existe o no hay permiso. */
export class NotAvailableError extends Error {
  readonly code = 'not_available'
  constructor(message = 'Este registro ya no está disponible o no tienes permiso para cambiarlo.') {
    super(message)
    this.name = 'NotAvailableError'
  }
}
