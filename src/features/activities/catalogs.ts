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
