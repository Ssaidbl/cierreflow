// Fechas y horas capturadas en la zona horaria del negocio (CLAUDE.md, "Localización").
// Un <input type="datetime-local"> no tiene zona horaria: su texto ("2026-11-17T10:30") se interpreta
// siempre en America/Mexico_City, igual que como se muestran las fechas (src/lib/format.ts), sin depender
// de la zona del navegador.

export const APP_TIME_ZONE = 'America/Mexico_City'

const INPUT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/

const partsFormats = new Map<string, Intl.DateTimeFormat>()

function partsFormat(timeZone: string): Intl.DateTimeFormat {
  let format = partsFormats.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    partsFormats.set(timeZone, format)
  }
  return format
}

type Parts = { year: number; month: number; day: number; hour: number; minute: number }

function partsIn(date: Date, timeZone: string): Parts & { second: number } {
  const values: Record<string, number> = {}
  for (const part of partsFormat(timeZone).formatToParts(date)) {
    if (part.type !== 'literal') values[part.type] = Number(part.value)
  }
  return {
    year: values.year ?? 0,
    month: values.month ?? 0,
    day: values.day ?? 0,
    hour: values.hour ?? 0,
    minute: values.minute ?? 0,
    second: values.second ?? 0,
  }
}

/** Diferencia en ms entre la hora local de la zona y UTC en ese instante. */
function offsetAt(utcMs: number, timeZone: string): number {
  const p = partsIn(new Date(utcMs), timeZone)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return asUtc - Math.floor(utcMs / 1000) * 1000
}

const pad = (value: number) => String(value).padStart(2, '0')

/** "2026-11-17T10:30" (para un input datetime-local) en la zona del negocio. */
export function toDateTimeInputValue(date: Date, timeZone = APP_TIME_ZONE): string {
  const p = partsIn(date, timeZone)
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`
}

/** Convierte el texto de un input datetime-local (hora de la zona del negocio) a un instante, o null. */
export function fromDateTimeInputValue(value: string, timeZone = APP_TIME_ZONE): Date | null {
  const match = INPUT_PATTERN.exec(value.trim())
  if (!match) return null
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ]
  const guess = Date.UTC(year, month - 1, day, hour, minute)
  let utc = guess - offsetAt(guess, timeZone)
  // Si el desfase cambió entre la suposición y el resultado (horario de verano), se recalcula.
  const second = guess - offsetAt(utc, timeZone)
  if (second !== utc) utc = second
  const date = new Date(utc)
  // Fechas imposibles (31 de febrero) o una hora que no existe en la zona no regresan igual.
  return toDateTimeInputValue(date, timeZone) ===
    `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}`
    ? date
    : null
}

/** Propuesta de próximo seguimiento: dentro de `days` días a las 10:00, hora del negocio. */
export function defaultFollowUpInputValue(
  days: number,
  now = new Date(),
  timeZone = APP_TIME_ZONE,
): string {
  const today = partsIn(now, timeZone)
  const target = new Date(Date.UTC(today.year, today.month - 1, today.day + days))
  return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(target.getUTCDate())}T10:00`
}

/** "2026-11-17": el día calendario de un instante en la zona del negocio. */
export function dayKeyInZone(date: Date, timeZone = APP_TIME_ZONE): string {
  const p = partsIn(date, timeZone)
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`
}

/** Inicio (00:00, hora del negocio) del día que está `days` días después del día de `date`. */
export function startOfDayInZone(date: Date, days = 0, timeZone = APP_TIME_ZONE): Date {
  const p = partsIn(date, timeZone)
  const target = new Date(Date.UTC(p.year, p.month - 1, p.day + days))
  const value = `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(target.getUTCDate())}T00:00`
  // Si la medianoche no existiera en la zona (cambio de horario a las 00:00), se usa la 01:00.
  return (
    fromDateTimeInputValue(value, timeZone) ??
    (fromDateTimeInputValue(value.replace('T00:00', 'T01:00'), timeZone) as Date)
  )
}
