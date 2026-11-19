import { formatLongDate } from '@/lib/format'

/**
 * "2026-11-19" → "19 de noviembre de 2026". Las fechas de los textos legales (versión de los términos, última
 * actualización del aviso) son días del calendario: se leen a mediodía UTC para que ninguna zona horaria las
 * cambie de día.
 */
export function formatLegalDate(day: string): string {
  return formatLongDate(`${day}T12:00:00Z`, 'UTC')
}
