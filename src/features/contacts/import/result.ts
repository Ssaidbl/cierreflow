import { z } from 'zod'

import { CONTACT_SOURCES } from '@/features/contacts/catalogs'
import { IMPORT_FIELDS } from '@/features/contacts/import/columns'
import type { ImportRowHint } from '@/features/contacts/import/normalize'
import { formatCount } from '@/lib/format'

// Respuesta de public.import_contacts (migración 20261119100000, diseño §1.7) y su explicación en palabras.
// La respuesta nunca trae valores (correos, teléfonos, nombres): solo el número de fila, el estado y el motivo.

const rowResultSchema = z.object({
  row: z.number().int().optional(),
  status: z.enum(['ready', 'imported', 'duplicate_file', 'duplicate_existing', 'invalid']),
  field: z.string().optional(),
  code: z.string().optional(),
  of_row: z.number().int().optional(),
})

export const importResultSchema = z.object({
  import_id: z.string().nullable(),
  dry_run: z.boolean(),
  replayed: z.boolean(),
  total_rows: z.number().int(),
  imported: z.number().int(),
  ready: z.number().int(),
  duplicates: z.number().int(),
  invalid: z.number().int(),
  plan: z.object({
    max_contacts: z.number().int().nullable(),
    active_contacts: z.number().int(),
    new_contacts: z.number().int(),
    exceeds: z.boolean(),
  }),
  rows: z.array(rowResultSchema),
})

export type ImportRowResult = z.infer<typeof rowResultSchema>
export type ImportResult = z.infer<typeof importResultSchema>

/**
 * Fila de una parte del archivo que no se pudo importar (sin conexión, error del servidor, límite del plan…).
 * Solo existe en el navegador (batches.ts): la base nunca la devuelve.
 */
export type NotImportedRow = { row: number; status: 'not_imported'; reason: string }
/** Estado de una fila tal como se muestra: lo que dijo la base o, si su parte falló, el motivo. */
export type ImportRowView = ImportRowResult | NotImportedRow
export type ImportRowStatus = ImportRowView['status']

export type RowTone = 'ok' | 'duplicate' | 'error'

export function rowTone(status: ImportRowStatus): RowTone {
  if (status === 'ready' || status === 'imported') return 'ok'
  if (status === 'invalid' || status === 'not_imported') return 'error'
  return 'duplicate'
}

export const SCIENTIFIC_PHONE_HINT =
  'Excel cambió el teléfono a notación científica: guarda esa columna como texto'

export const ACCEPTED_SOURCES = Object.values(CONTACT_SOURCES).join(', ')

function byField(field: string | undefined): string {
  return field === 'phone' ? 'teléfono' : 'correo'
}

function invalidText(result: ImportRowResult, hint: ImportRowHint | undefined): string {
  if (result.code === 'too_long') {
    const field = IMPORT_FIELDS.find((item) => item.key === result.field)
    return field?.maxLength
      ? `Error: texto demasiado largo en ${field.label} (máximo ${formatCount(field.maxLength)} caracteres)`
      : 'Error: texto demasiado largo'
  }
  switch (result.field) {
    case 'first_name':
      return 'Error: el nombre es obligatorio'
    case 'email':
      return 'Error: correo no válido'
    case 'phone':
      return hint?.phoneScientific
        ? `Error: teléfono no válido. ${SCIENTIFIC_PHONE_HINT}`
        : 'Error: teléfono no válido'
    case 'source':
      return 'Error: origen no reconocido'
    case 'row':
      return 'Error: no pudimos leer esta fila'
    default:
      return 'Error: algún dato no es válido'
  }
}

/** "Tu sesión terminó." → "tu sesión terminó." (para seguir una frase después de dos puntos). */
export function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1)
}

/** Estado de una fila en español claro ("Lista", "Ya existe en tus contactos (mismo correo)"…). */
export function describeRowResult(result: ImportRowView, hint?: ImportRowHint): string {
  switch (result.status) {
    case 'ready':
      return 'Lista'
    case 'imported':
      return 'Importada'
    case 'duplicate_file':
      return result.of_row
        ? `Duplicada en el archivo (igual a la fila ${result.of_row}, por ${byField(result.field)})`
        : 'Duplicada en el archivo'
    case 'duplicate_existing':
      return result.field
        ? `Ya existe en tus contactos (mismo ${byField(result.field)})`
        : 'Ya existe en tus contactos'
    case 'invalid':
      return invalidText(result, hint)
    case 'not_imported':
      return `No se importó: ${lowerFirst(result.reason)}`
  }
}

/** ¿Alguna fila trae un origen que no está en la lista? (para mostrar los valores aceptados). */
export function hasUnknownSource(result: { rows: readonly ImportRowView[] }): boolean {
  return result.rows.some((row) => row.status === 'invalid' && row.field === 'source')
}

/** Línea del plan: cuántos contactos permite, cuántos hay y cuántos agregaría el archivo. */
export function planSummary(plan: ImportResult['plan']): string {
  const active = formatCount(plan.active_contacts)
  const added = formatCount(plan.new_contacts)
  if (plan.max_contacts === null) {
    return `Tu plan no tiene límite de contactos. Tienes ${active} y este archivo agregaría ${added}.`
  }
  return `Tu plan permite hasta ${formatCount(plan.max_contacts)} contactos. Tienes ${active} y este archivo agregaría ${added}.`
}

/** Mensaje cuando el archivo no cabe en el plan (el mismo cálculo que hace la base). */
export function planExceededMessage(plan: ImportResult['plan']): string {
  const max = plan.max_contacts ?? 0
  const room = Math.max(max - plan.active_contacts, 0)
  return `Tu plan permite hasta ${formatCount(max)} contactos. Tienes ${formatCount(plan.active_contacts)} y el archivo trae ${formatCount(plan.new_contacts)} nuevos: puedes importar ${formatCount(room)} como máximo. Quita filas del archivo y vuelve a subirlo.`
}
