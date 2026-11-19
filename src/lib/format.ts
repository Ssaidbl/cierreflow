// Fechas en español de México y en la zona horaria del negocio (CLAUDE.md, "Localización"; la zona sale de
// Configuración → Preferencias, src/lib/datetime.ts).
import { businessTimeZone, parseCalendarDay } from '@/lib/datetime'

const dateFormats = new Map<string, Intl.DateTimeFormat>()
const longDateFormats = new Map<string, Intl.DateTimeFormat>()
const dateTimeFormats = new Map<string, Intl.DateTimeFormat>()

function cached(
  cache: Map<string, Intl.DateTimeFormat>,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  let format = cache.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat('es-MX', { ...options, timeZone })
    cache.set(timeZone, format)
  }
  return format
}

/** "17 nov 2026" */
export function formatDate(value: string | Date, timeZone = businessTimeZone()): string {
  return cached(dateFormats, timeZone, { dateStyle: 'medium' }).format(new Date(value))
}

/** "17 de noviembre de 2026" (textos legales y fechas que se leen dentro de una frase). */
export function formatLongDate(value: string | Date, timeZone = businessTimeZone()): string {
  return cached(longDateFormats, timeZone, { dateStyle: 'long' }).format(new Date(value))
}

/** "17 nov 2026, 10:30 a.m." */
export function formatDateTime(value: string | Date, timeZone = businessTimeZone()): string {
  return cached(dateTimeFormats, timeZone, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  )
}

// En UTC porque parseCalendarDay da la medianoche UTC del día: así el día nunca se recorre.
const calendarDayFormat = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'UTC' })

/**
 * "19 de diciembre de 2026": un día de calendario ("2026-12-19", como "pagado hasta"), sin conversión de zona
 * horaria. Un texto que no es un día válido se devuelve igual.
 */
export function formatCalendarDate(day: string): string {
  const value = parseCalendarDay(day)
  return value ? calendarDayFormat.format(value) : day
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
