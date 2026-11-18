// Fechas en español de México y en la zona horaria por defecto del negocio (CLAUDE.md, "Localización").
const TIME_ZONE = 'America/Mexico_City'

const dateFormat = new Intl.DateTimeFormat('es-MX', {
  dateStyle: 'medium',
  timeZone: TIME_ZONE,
})
const dateTimeFormat = new Intl.DateTimeFormat('es-MX', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: TIME_ZONE,
})

/** "17 nov 2026" */
export function formatDate(value: string | Date): string {
  return dateFormat.format(new Date(value))
}

/** "17 nov 2026, 10:30 a.m." */
export function formatDateTime(value: string | Date): string {
  return dateTimeFormat.format(new Date(value))
}
