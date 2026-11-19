import { CONTACT_SOURCES } from '@/features/contacts/catalogs'
import { IMPORT_FIELDS, type ImportField } from '@/features/contacts/import/columns'
import type { ImportRowPayload } from '@/features/contacts/import/normalize'
import {
  lowerFirst,
  type ImportResult,
  type ImportRowResult,
  type ImportRowView,
} from '@/features/contacts/import/result'

// Importación por partes. El archivo (hasta 1,000 filas) se manda a public.import_contacts en partes de 200
// filas, una tras otra, para no depender del tamaño máximo de una petición. Cada parte es una transacción con su
// propio registro en contact_imports y su propio identificador (request_id), calculado a partir de su contenido:
// si una parte se vuelve a mandar (reintento, recargar la página, volver a subir el mismo archivo), la base
// devuelve el resultado guardado en lugar de importarla otra vez.
//
// La base solo ve las filas de cada parte: las duplicadas entre partes se buscan aquí, en todo el archivo, con
// las mismas reglas que la base (migración 20261119100000, sección 6). Se mandan sin datos, marcadas con
// duplicate_of_row, para que la base las cuente: así cada registro de la bitácora dice lo mismo que la pantalla.

/** Filas por parte. */
export const IMPORT_BATCH_SIZE = 200

/** Una parte del archivo: se manda en una sola llamada. */
export type ImportBatch = {
  /** Primer y último número de fila de la hoja que abarca la parte. */
  firstRow: number
  lastRow: number
  /** Las filas que se mandan, en orden; las duplicadas encontradas en el navegador van sin datos, marcadas. */
  rows: ImportRowPayload[]
  /** Posición (en las filas del archivo) de cada una de `rows`. */
  positions: number[]
}

export type BatchedImport = {
  /** Filas con datos del archivo. */
  total: number
  batches: ImportBatch[]
  /** Filas que repiten el correo o el teléfono de una fila anterior del archivo, por posición. */
  fileDuplicates: Map<number, ImportRowResult>
}

// ── Duplicados en todo el archivo ────────────────────────────────────────────
// Las mismas revisiones y la misma normalización que public.import_contacts: solo una fila que la base daría por
// buena puede ser "la primera" de un correo o teléfono.

const EMAIL_FORMAT = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const E164 = /^\+[1-9][0-9]{7,14}$/
const OLD_MX_MOBILE = /^\+521[0-9]{10}$/
const SOURCES = new Set<string>(Object.keys(CONTACT_SOURCES))

/** Texto sin espacios a los lados, o null si queda vacío (nullif(trim(…), '') en la base). */
function text(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? ''
  return trimmed === '' ? null : trimmed
}

/** Caracteres como los cuenta Postgres (char_length), no unidades UTF-16. */
function charLength(value: string): number {
  return [...value].length
}

/** El correo como lo compara la base: sin espacios a los lados y en minúsculas. */
export function emailKey(value: string | undefined): string | null {
  return text(value)?.toLowerCase() ?? null
}

/**
 * El teléfono como lo compara la base (private.normalize_phone_text): sin espacios, guiones, puntos ni
 * paréntesis, y el celular viejo de México (+52 1 + 10 dígitos) sin el "1".
 */
export function phoneKey(value: string | undefined): string | null {
  const compact = (value ?? '').trim().replace(/[\s().-]/g, '')
  if (compact === '') return null
  return OLD_MX_MOBILE.test(compact) ? `+52${compact.slice(4)}` : compact
}

const MAX_LENGTH = new Map<ImportField, number>(
  IMPORT_FIELDS.flatMap((field) =>
    field.maxLength !== null && field.key !== 'email'
      ? [[field.key, field.maxLength] as const]
      : [],
  ),
)

/** ¿La base daría esta fila por buena (sin contar duplicados)? */
export function passesRowChecks(row: ImportRowPayload): boolean {
  if (!Number.isInteger(row.row) || row.row < 1 || row.row > 9_999_999) return false
  if (text(row.first_name) === null) return false
  for (const [field, max] of MAX_LENGTH) {
    const value = text(row[field])
    if (value !== null && charLength(value) > max) return false
  }
  const email = emailKey(row.email)
  if (email !== null && (charLength(email) > 254 || !EMAIL_FORMAT.test(email))) return false
  const phone = phoneKey(row.phone)
  if (phone !== null && !E164.test(phone)) return false
  const source = text(row.source)
  if (source !== null && !SOURCES.has(source)) return false
  return true
}

/**
 * Filas que repiten el correo (primero) o el teléfono de una fila anterior del archivo. Gana la primera fila
 * que la base daría por buena; las que tienen errores no cuentan como primeras.
 */
export function findFileDuplicates(
  rows: readonly ImportRowPayload[],
): Map<number, ImportRowResult> {
  const duplicates = new Map<number, ImportRowResult>()
  const seenEmail = new Map<string, number>()
  const seenPhone = new Map<string, number>()
  rows.forEach((row, position) => {
    if (!passesRowChecks(row)) return
    const email = emailKey(row.email)
    const phone = phoneKey(row.phone)
    const emailOf = email === null ? undefined : seenEmail.get(email)
    const phoneOf = phone === null ? undefined : seenPhone.get(phone)
    if (emailOf !== undefined) {
      duplicates.set(position, {
        row: row.row,
        status: 'duplicate_file',
        field: 'email',
        of_row: emailOf,
      })
    } else if (phoneOf !== undefined) {
      duplicates.set(position, {
        row: row.row,
        status: 'duplicate_file',
        field: 'phone',
        of_row: phoneOf,
      })
    } else {
      if (email !== null) seenEmail.set(email, row.row)
      if (phone !== null) seenPhone.set(phone, row.row)
    }
  })
  return duplicates
}

/** Parte el archivo en partes de `size` filas (en orden, con su número de fila) y aparta las duplicadas. */
export function splitIntoBatches(
  rows: readonly ImportRowPayload[],
  size: number = IMPORT_BATCH_SIZE,
): BatchedImport {
  const fileDuplicates = findFileDuplicates(rows)
  const batches: ImportBatch[] = []
  for (let start = 0; start < rows.length; start += size) {
    const chunk = rows.slice(start, start + size)
    const batch: ImportBatch = {
      firstRow: chunk[0]?.row ?? 0,
      lastRow: chunk.at(-1)?.row ?? 0,
      rows: [],
      positions: [],
    }
    chunk.forEach((row, offset) => {
      const duplicate = fileDuplicates.get(start + offset)
      batch.rows.push(
        duplicate
          ? {
              row: row.row,
              duplicate_of_row: duplicate.of_row ?? 0,
              ...(duplicate.field === 'email' || duplicate.field === 'phone'
                ? { duplicate_field: duplicate.field }
                : {}),
            }
          : row,
      )
      batch.positions.push(start + offset)
    })
    if (batch.rows.length > 0) batches.push(batch)
  }
  return { total: rows.length, batches, fileDuplicates }
}

// ── Identificador de cada parte ──────────────────────────────────────────────

/**
 * request_id de una parte: un UUID que sale del SHA-256 del negocio y de las filas tal como se mandan. El mismo
 * contenido da siempre el mismo identificador (la base no lo importa dos veces); otro negocio u otras filas,
 * uno distinto. Formato UUID versión 8 (RFC 9562, "a la medida") con la variante estándar.
 */
export async function batchRequestId(
  organizationId: string,
  rows: readonly ImportRowPayload[],
): Promise<string> {
  const data = new TextEncoder().encode(`${organizationId}|${JSON.stringify(rows)}`)
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data)).slice(0, 16)
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x80
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

// ── Mandar las partes ────────────────────────────────────────────────────────

/** "Parte 2 de 5" mientras se revisa o se importa. */
export type BatchProgress = { current: number; total: number }

/** "Importando…" o, con varias partes, "Importando… lote 2 de 5". */
export function batchProgressText(verb: string, progress: BatchProgress | null): string {
  if (!progress || progress.total <= 1) return `${verb}…`
  return `${verb}… lote ${progress.current} de ${progress.total}`
}

export type BatchOutcome =
  | { status: 'done'; result: ImportResult }
  /** Se mandó y falló (o no llegó respuesta). */
  | { status: 'failed'; reason: string }
  /** No se mandó: una parte anterior falló por algo que también la haría fallar a ella (límite del plan…). */
  | { status: 'not_sent'; reason: string }

type SendBatch = (batch: ImportBatch) => Promise<ImportResult>

async function sendChecked(send: SendBatch, batch: ImportBatch): Promise<ImportResult> {
  const result = await send(batch)
  // La base devuelve una fila de resultado por cada fila que recibe, en el mismo orden.
  if (result.rows.length !== batch.rows.length) {
    throw new Error('Respuesta incompleta de import_contacts')
  }
  return result
}

/**
 * Revisión (sin guardar nada): todas las partes, una tras otra. Si una falla, la revisión entera falla (no hay
 * nada que reintentar a medias: se vuelve a revisar todo).
 */
export async function reviewBatches({
  parts,
  send,
  onProgress,
}: {
  parts: BatchedImport
  send: SendBatch
  onProgress?: (progress: BatchProgress) => void
}): Promise<ImportResult[]> {
  const results: ImportResult[] = []
  for (const [index, batch] of parts.batches.entries()) {
    onProgress?.({ current: index + 1, total: parts.batches.length })
    results.push(await sendChecked(send, batch))
  }
  return results
}

/**
 * Importación real: manda, una tras otra, las partes que todavía no se importaron (todas la primera vez; en un
 * reintento, solo las que fallaron o no se mandaron). Si una parte falla, se anota el motivo y se sigue con las
 * demás, salvo que el error haga fallar también a las siguientes (`stops`): entonces quedan como no enviadas.
 * Devuelve el resultado de cada parte, en el orden de `parts.batches`.
 */
export async function importBatches({
  parts,
  previous = [],
  send,
  describeError,
  stops,
  onProgress,
}: {
  parts: BatchedImport
  previous?: readonly (BatchOutcome | undefined)[]
  send: SendBatch
  describeError: (error: unknown) => string
  stops: (error: unknown) => boolean
  onProgress?: (progress: BatchProgress) => void
}): Promise<BatchOutcome[]> {
  const outcomes = parts.batches.map(
    (_, index): BatchOutcome => previous[index] ?? { status: 'not_sent', reason: 'No se envió.' },
  )
  const pending = pendingBatches(outcomes)
  for (const [step, index] of pending.entries()) {
    const batch = parts.batches[index]
    if (!batch) continue
    onProgress?.({ current: step + 1, total: pending.length })
    try {
      outcomes[index] = { status: 'done', result: await sendChecked(send, batch) }
    } catch (error) {
      const reason = describeError(error)
      outcomes[index] = { status: 'failed', reason }
      if (stops(error)) {
        for (const rest of pending.slice(step + 1)) outcomes[rest] = { status: 'not_sent', reason }
        break
      }
    }
  }
  return outcomes
}

/** Índices de las partes que hay que volver a mandar. */
export function pendingBatches(outcomes: readonly BatchOutcome[]): number[] {
  return outcomes.flatMap((outcome, index) => (outcome.status === 'done' ? [] : [index]))
}

// ── Juntar los resultados ────────────────────────────────────────────────────

export type RowRange = { firstRow: number; lastRow: number }
export type FailedRange = RowRange & { reason: string }

export type ImportSummary = {
  /** El estado de cada fila del archivo, en el orden del archivo (el mismo que sus filas y `hints`). */
  rows: ImportRowView[]
  ready: number
  imported: number
  duplicates: number
  invalid: number
  /** Filas de partes que fallaron o no se mandaron. */
  notImported: number
  /** Filas de las partes que la base ya había importado antes (mismo identificador): no se repitieron. */
  replayed: RowRange[]
  /** Todas las partes ya se habían importado antes. */
  allReplayed: boolean
  /** Filas que no se importaron, con el motivo (partes seguidas con el mismo motivo van juntas). */
  failed: FailedRange[]
  /** Al menos una parte se procesó. */
  anyDone: boolean
}

export type ImportPlanUsage = ImportResult['plan']
export type ImportReview = ImportSummary & { plan: ImportPlanUsage }

/** Junta los rangos de partes seguidas (índices consecutivos) con el mismo motivo. */
function joinRanges<T extends RowRange>(
  items: readonly { index: number; range: T }[],
  same: (a: T, b: T) => boolean,
): T[] {
  const joined: { index: number; range: T }[] = []
  for (const item of items) {
    const last = joined.at(-1)
    if (last && last.index === item.index - 1 && same(last.range, item.range)) {
      last.range = { ...last.range, lastRow: item.range.lastRow }
      last.index = item.index
    } else {
      joined.push({ index: item.index, range: { ...item.range } })
    }
  }
  return joined.map((item) => item.range)
}

/** El resultado de todo el archivo a partir del de cada parte. */
export function mergeOutcomes(
  parts: BatchedImport,
  outcomes: readonly BatchOutcome[],
): ImportSummary {
  // Las duplicadas del archivo van en su parte y las cuenta la base (vienen en result.rows y result.duplicates).
  const rows: (ImportRowView | undefined)[] = Array.from({ length: parts.total })
  const summary: Omit<ImportSummary, 'rows' | 'replayed' | 'failed' | 'allReplayed'> = {
    ready: 0,
    imported: 0,
    duplicates: 0,
    invalid: 0,
    notImported: 0,
    anyDone: false,
  }
  const replayed: { index: number; range: RowRange }[] = []
  const failed: { index: number; range: FailedRange }[] = []

  parts.batches.forEach((batch, index) => {
    const outcome = outcomes[index]
    const range = { firstRow: batch.firstRow, lastRow: batch.lastRow }
    if (outcome?.status === 'done') {
      const { result } = outcome
      summary.anyDone = true
      summary.ready += result.ready
      summary.imported += result.imported
      summary.duplicates += result.duplicates
      summary.invalid += result.invalid
      if (result.replayed) replayed.push({ index, range })
      batch.positions.forEach((position, offset) => {
        rows[position] = result.rows[offset]
      })
      return
    }
    const reason = outcome?.reason ?? 'Ocurrió un error inesperado. Intenta de nuevo.'
    failed.push({ index, range: { ...range, reason } })
    summary.notImported += batch.rows.length
    batch.positions.forEach((position, offset) => {
      rows[position] = { row: batch.rows[offset]?.row ?? 0, status: 'not_imported', reason }
    })
  })

  return {
    ...summary,
    rows: rows.map(
      (row): ImportRowView =>
        row ?? { row: 0, status: 'not_imported', reason: 'Ocurrió un error inesperado.' },
    ),
    replayed: joinRanges(replayed, () => true),
    allReplayed: parts.batches.length > 0 && replayed.length === parts.batches.length,
    failed: joinRanges(failed, (a, b) => a.reason === b.reason),
  }
}

/**
 * La revisión de todo el archivo. El plan: el máximo y los contactos que ya hay salen de la primera parte (la
 * revisión no guarda nada, así que no cambian entre partes); los nuevos son todas las filas listas.
 */
export function mergeReview(parts: BatchedImport, results: readonly ImportResult[]): ImportReview {
  const first = results[0]
  if (!first) throw new Error('La revisión no devolvió ninguna parte')
  const summary = mergeOutcomes(
    parts,
    results.map((result) => ({ status: 'done', result })),
  )
  const max = first.plan.max_contacts
  const active = first.plan.active_contacts
  return {
    ...summary,
    plan: {
      max_contacts: max,
      active_contacts: active,
      new_contacts: summary.ready,
      exceeds: max !== null && active + summary.ready > max,
    },
  }
}

function rowsText(range: RowRange): string {
  return range.firstRow === range.lastRow
    ? `la fila ${range.firstRow}`
    : `las filas ${range.firstRow} a ${range.lastRow}`
}

/** "No se importaron las filas 401 a 600: no pudimos conectar con el servidor…" */
export function failedRangeText(range: FailedRange): string {
  const verb = range.firstRow === range.lastRow ? 'No se importó' : 'No se importaron'
  return `${verb} ${rowsText(range)}: ${lowerFirst(range.reason)}`
}

/** "Filas 2 a 201: esta parte ya se había importado antes; no se repitió." */
export function replayedRangeText(range: RowRange): string {
  const rows = rowsText(range)
  return `${rows.charAt(0).toUpperCase()}${rows.slice(1)}: esta parte ya se había importado antes; no se repitió.`
}
