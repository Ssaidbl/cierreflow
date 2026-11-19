import { formatLongDate } from '@/lib/format'

/**
 * "2026-11-19" → "19 de noviembre de 2026". Las fechas de los textos legales (versión de los términos, última
 * actualización del aviso) son días del calendario: se leen a mediodía UTC para que ninguna zona horaria las
 * cambie de día.
 */
export function formatLegalDate(day: string): string {
  return formatLongDate(`${day}T12:00:00Z`, 'UTC')
}

/** "2026-11-19.2" → { day: "2026-11-19", revision: 2 }; "2026-11-19" → { day: "2026-11-19", revision: null }. */
export function parseTermsVersion(version: string): { day: string; revision: number | null } {
  const [day = version, revision] = version.split('.')
  return { day, revision: revision ? Number(revision) : null }
}

/** "versión 2 del 19 de noviembre de 2026" (o "versión del …" si es la única de ese día). */
export function describeTermsVersion(version: string): string {
  const { day, revision } = parseTermsVersion(version)
  return `versión ${revision ? `${revision} ` : ''}del ${formatLegalDate(day)}`
}
