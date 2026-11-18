import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js'

// Antes de 2020 los celulares de México se marcaban con un "1" después del +52 (+52 1 55…).
// Ya no existe, pero mucha gente lo sigue escribiendo: se quita para no rechazar números válidos.
const LEGACY_MX_MOBILE = /^\+52\s*1([\s\d().-]{10,})$/

/**
 * Normaliza un teléfono a E.164 (p. ej. "55 1234 5678" → "+525512345678").
 * Sin prefijo internacional se asume México. Devuelve null si no es un número válido.
 */
export function normalizePhone(input: string, defaultCountry: CountryCode = 'MX'): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  const candidates = [trimmed]
  const legacy = LEGACY_MX_MOBILE.exec(trimmed)
  if (legacy?.[1]) candidates.push(`+52${legacy[1]}`)
  for (const candidate of candidates) {
    const phone = parsePhoneNumberFromString(candidate, defaultCountry)
    if (phone?.isValid()) return phone.number
  }
  return null
}

/** Teléfono E.164 en formato legible (p. ej. "+52 55 1234 5678"). Si no se puede, lo devuelve igual. */
export function formatPhone(e164: string): string {
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164
}
