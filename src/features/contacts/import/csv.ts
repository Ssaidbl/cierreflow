import { IMPORT_FIELDS } from '@/features/contacts/import/columns'
import {
  buildImportTable,
  ImportFileError,
  MAX_IMPORT_ROWS,
  type ImportTable,
} from '@/features/contacts/import/table'
import { toCsv } from '@/lib/csv'

// Lectura y escritura de CSV. papaparse se carga solo cuando hace falta (import dinámico): no entra en el
// paquete principal de la app.

// Filas crudas que se leen como máximo: títulos + 1,000 + 1 para saber que hay de más, con margen para filas
// vacías intercaladas. papaparse 5.7.0 se vuelve muy lento (cuadrático) con archivos enormes de una sola
// columna entre comillas; cortar la lectura en un número fijo de filas, más el límite de 5 MB, lo evita.
export const CSV_MAX_RAW_ROWS = 2 * (MAX_IMPORT_ROWS + 1)

const DELIMITERS = [',', ';', '\t', '|'] as const

/**
 * Bytes del archivo → texto. Excel guarda "CSV UTF-8" (con BOM) o "CSV" en Windows-1252 (acentos como un solo
 * byte): se intenta UTF-8 estricto y, si falla, Windows-1252. También acepta UTF-16 con BOM.
 */
export function decodeCsvBytes(bytes: Uint8Array): string {
  let text: string
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    text = new TextDecoder('utf-16le').decode(bytes)
  } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    text = new TextDecoder('utf-16be').decode(bytes)
  } else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      text = new TextDecoder('windows-1252').decode(bytes)
    }
  }
  return text.replace(/^\uFEFF/, '')
}

/**
 * Separador de columnas según la fila de títulos: el que más aparece fuera de comillas (Excel en español a
 * veces usa ";"). Sin ninguno (una sola columna) se usa la coma.
 */
export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r\n|\n|\r/).find((line) => line.trim() !== '') ?? ''
  const counts = new Map<string, number>(DELIMITERS.map((delimiter) => [delimiter, 0]))
  let quoted = false
  for (const char of firstLine) {
    if (char === '"') quoted = !quoted
    else if (!quoted && counts.has(char)) counts.set(char, (counts.get(char) ?? 0) + 1)
  }
  let best = ','
  let bestCount = 0
  for (const [delimiter, count] of counts) {
    if (count > bestCount) {
      best = delimiter
      bestCount = count
    }
  }
  return best
}

/** Texto CSV → tabla. Lanza ImportFileError con un mensaje claro si el archivo no se puede usar. */
export async function parseCsvText(text: string): Promise<ImportTable> {
  const { default: Papa } = await import('papaparse')
  // Sin `header` ni `skipEmptyLines`: las filas vacías se saltan en buildImportTable, que así conserva el
  // número de fila de cada contacto tal como se ve en Excel.
  const result = Papa.parse<string[]>(text, {
    delimiter: detectDelimiter(text),
    preview: CSV_MAX_RAW_ROWS,
    skipEmptyLines: false,
  })
  const quoteError = result.errors.find((error) => error.type === 'Quotes')
  if (quoteError) {
    const row =
      typeof quoteError.row === 'number' ? ` (cerca de la fila ${quoteError.row + 1})` : ''
    throw new ImportFileError(
      `El archivo tiene comillas sin cerrar${row}. Ábrelo en Excel, guárdalo de nuevo e intenta otra vez.`,
    )
  }
  return buildImportTable(result.data, { truncated: result.meta.truncated })
}

export async function parseCsv(bytes: Uint8Array): Promise<ImportTable> {
  return parseCsvText(decodeCsvBytes(bytes))
}

// ── Escritura ────────────────────────────────────────────────────────────────
// El escritor genérico, con la protección contra fórmulas, está en src/lib/csv.ts (lo usa también la exportación
// de datos); se reexporta aquí para quien ya lo importaba de este módulo.
export { escapeFormula, toCsv } from '@/lib/csv'

/** Plantilla CSV: solo la fila de títulos (sin datos de ejemplo que se pudieran importar por error). */
export function csvTemplate(): string {
  return toCsv([IMPORT_FIELDS.map((field) => field.label)])
}
