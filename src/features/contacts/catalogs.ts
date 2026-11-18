// Catálogos de contactos. Los valores coinciden con los checks de public.contacts y public.activities.

export const CONTACT_SOURCES = {
  referral: 'Recomendación',
  website: 'Sitio web',
  social_media: 'Redes sociales',
  walk_in: 'Visitó el negocio',
  phone: 'Llamada',
  whatsapp: 'WhatsApp',
  event: 'Evento',
  other: 'Otro',
} as const

export type ContactSource = keyof typeof CONTACT_SOURCES
export const CONTACT_SOURCE_VALUES = Object.keys(CONTACT_SOURCES) as [
  ContactSource,
  ...ContactSource[],
]

export const CONTACTS_PAGE_SIZE = 25

export const CONTACT_SORTS = {
  recientes: 'Más recientes',
  nombre: 'Nombre (A–Z)',
  antiguos: 'Más antiguos',
} as const

export type ContactSort = keyof typeof CONTACT_SORTS
