// Tipos de actividad. Los valores coinciden con el check de public.activities.

// Tipos que una persona puede registrar. `stage_change` solo lo crea la base al mover una oportunidad.
export const ACTIVITY_TYPES = {
  note: 'Nota',
  call: 'Llamada',
  email: 'Correo',
  meeting: 'Reunión',
  whatsapp: 'WhatsApp',
  visit: 'Visita',
} as const

export type ActivityType = keyof typeof ACTIVITY_TYPES
export const ACTIVITY_TYPE_VALUES = Object.keys(ACTIVITY_TYPES) as [ActivityType, ...ActivityType[]]

// Mensaje de WhatsApp abierto desde CierreFlow con un enlace wa.me (src/features/whatsapp). Tipo `whatsapp` con
// metadata {"via": "wa_link", "template_name"?}: la persona dijo que lo envió; CierreFlow no puede confirmarlo.
export type WhatsAppLinkMetadata = { via: 'wa_link'; template_name?: string }

export const WHATSAPP_LINK_TITLE = 'Mensaje de WhatsApp'

export function isWhatsAppLinkActivity(type: string, metadata: unknown): boolean {
  return (
    type === 'whatsapp' &&
    typeof metadata === 'object' &&
    metadata !== null &&
    (metadata as { via?: unknown }).via === 'wa_link'
  )
}
