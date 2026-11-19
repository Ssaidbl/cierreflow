import { CONTACT_SOURCES } from '@/features/contacts/catalogs'
import { IMPORT_FIELDS } from '@/features/contacts/import/columns'
import {
  buildImportTable,
  ImportFileError,
  type ImportTable,
} from '@/features/contacts/import/table'

// Lectura y escritura de Excel (.xlsx). read-excel-file y write-excel-file se cargan solo cuando hace falta
// (import dinámico): no entran en el paquete principal de la app.

export const XLSX_READ_TIMEOUT_MS = 20_000
export const XLSX_READ_ERROR =
  'No pudimos leer el archivo. Guárdalo de nuevo en Excel o como CSV e intenta otra vez.'
export const XLS_NOT_SUPPORTED =
  'Ese archivo es de una versión antigua de Excel (.xls). Ábrelo en Excel y guárdalo como .xlsx o como CSV.'

/** Lo que puede traer una celda de read-excel-file. */
export type SheetCell = string | number | boolean | Date | null | undefined

const pad = (value: number) => String(value).padStart(2, '0')

/**
 * Celda → texto. Un número guardado como número (p. ej. un teléfono) queda sin ".0" ni notación científica;
 * una fecha, como AAAA-MM-DD.
 */
export function sheetCellToText(cell: SheetCell): string {
  if (cell === null || cell === undefined) return ''
  if (typeof cell === 'string') return cell
  if (typeof cell === 'number') {
    if (!Number.isFinite(cell)) return ''
    // Enteros hasta 1e21 se escriben con todos sus dígitos; los demás como los da JavaScript.
    return Number.isInteger(cell) && Math.abs(cell) < 1e21 ? cell.toFixed(0) : String(cell)
  }
  if (typeof cell === 'boolean') return cell ? 'VERDADERO' : 'FALSO'
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
    return `${cell.getUTCFullYear()}-${pad(cell.getUTCMonth() + 1)}-${pad(cell.getUTCDate())}`
  }
  return ''
}

export function sheetToTable(rows: readonly (readonly SheetCell[])[]): ImportTable {
  return buildImportTable(rows.map((row) => row.map(sheetCellToText)))
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ImportFileError(XLSX_READ_ERROR)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

function isXlsError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'XLS_FILE_NOT_SUPPORTED'
  )
}

/**
 * Primera hoja del archivo → tabla. Con hojas grandes, read-excel-file descomprime en un Web Worker `blob:`
 * (la CSP lo permite con `worker-src 'self' blob:`, public/_headers); si algo se atora, a los 20 s se avisa.
 */
export async function readXlsx(
  file: Blob,
  timeoutMs: number = XLSX_READ_TIMEOUT_MS,
): Promise<ImportTable> {
  let rows: SheetCell[][]
  try {
    const { readSheet } = await import('read-excel-file/browser')
    rows = (await withTimeout(readSheet(file), timeoutMs)) as SheetCell[][]
  } catch (error) {
    if (error instanceof ImportFileError) throw error
    throw new ImportFileError(isXlsError(error) ? XLS_NOT_SUPPORTED : XLSX_READ_ERROR)
  }
  return sheetToTable(rows)
}

/**
 * Plantilla de Excel: la hoja "Contactos" solo con la fila de títulos (sin datos de ejemplo que se pudieran
 * importar por error) y una hoja "Instrucciones". Solo se lee la primera hoja al importar.
 */
export async function xlsxTemplate(): Promise<Blob> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const sources = Object.values(CONTACT_SOURCES).join(', ')
  const instructions = [
    'Escribe un contacto por fila en la hoja "Contactos", debajo de los títulos.',
    'Solo el Nombre es obligatorio. Las demás columnas puedes dejarlas vacías.',
    'Teléfono: con lada, por ejemplo 55 1234 5678. Si es de otro país, empieza con + y la lada del país.',
    `Origen: ${sources}. También puedes dejarlo vacío.`,
    'Máximo 1,000 contactos por archivo.',
  ]
  return writeXlsxFile([
    {
      sheet: 'Contactos',
      data: [IMPORT_FIELDS.map((field) => ({ value: field.label, fontWeight: 'bold' as const }))],
      columns: IMPORT_FIELDS.map((field) => ({ width: field.key === 'notes' ? 40 : 20 })),
      stickyRowsCount: 1,
    },
    {
      sheet: 'Instrucciones',
      data: instructions.map((line) => [line]),
      columns: [{ width: 100 }],
    },
  ]).toBlob()
}
