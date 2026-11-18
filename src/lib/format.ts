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

const countFormat = new Intl.NumberFormat('es-MX')

/** "1,240" */
export function formatCount(value: number): string {
  return countFormat.format(value)
}

/** "1 contacto" / "12 contactos": la cantidad con el sustantivo en singular o plural. */
export function formatCountOf(value: number, singular: string, plural: string): string {
  return `${formatCount(value)} ${value === 1 ? singular : plural}`
}

const currencyFormat = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' })

/** "$12,500.00" (pesos mexicanos). */
export function formatCurrency(value: number): string {
  return currencyFormat.format(value)
}

/** Monto escrito por una persona ("12,500.50", "$ 3500", "900.5") → número, o null si no es válido. */
export function parseMoney(input: string): number | null {
  const text = input.replace(/[\s$]/g, '').replace(/MXN$/i, '')
  if (text === '') return null
  // Comas como separador de miles (formato es-MX) y hasta dos decimales con punto.
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(text)) return null
  return Number(text.replaceAll(',', ''))
}
