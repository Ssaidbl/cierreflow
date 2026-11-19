import { formatCount } from '@/lib/format'

// El archivo ya leído (CSV o Excel) como una tabla de textos: la primera fila con datos son los títulos y
// cada fila siguiente conserva su número de fila en la hoja (el que la persona ve en Excel).

/** Máximo de filas con datos por importación (lo mismo que acepta public.import_contacts). */
export const MAX_IMPORT_ROWS = 1000
/** Tamaño máximo del archivo. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024

export type ImportRow = {
  /** Número de fila en la hoja (los títulos suelen ser la fila 1). */
  row: number
  cells: string[]
}

export type ImportTable = {
  headers: string[]
  headerRow: number
  rows: ImportRow[]
  columnCount: number
}

/** Un problema con el archivo que la persona puede corregir; el mensaje ya está en español. */
export class ImportFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ImportFileError'
  }
}

export function tooManyRowsMessage(count: number, exact = true): string {
  const limit = formatCount(MAX_IMPORT_ROWS)
  const amount = exact ? formatCount(count) : `más de ${limit}`
  return `El archivo tiene ${amount} filas con datos; el máximo es ${limit} por importación. Divídelo en partes.`
}

/** Fila sin nada escrito (solo espacios o celdas vacías, como las que deja Excel al final). */
export function isBlankRow(cells: readonly string[]): boolean {
  return cells.every((cell) => cell.trim() === '')
}

// La exportación de filas con error (errors-export.ts) antepone un apóstrofo a los textos que empiezan con
// = + - @ para que Excel no los tome como fórmulas. Si la persona corrige ese archivo y lo vuelve a subir, el
// apóstrofo se quita para recuperar el dato original ("'+52 55…" → "+52 55…").
const ESCAPED_FORMULA = /^'(?=[=+\-@\t\r])/

export function unescapeCell(text: string): string {
  return text.replace(ESCAPED_FORMULA, '')
}

/**
 * Arma la tabla a partir de las filas crudas del archivo (índice 0 = fila 1 de la hoja). Se saltan las filas
 * vacías; la primera con datos son los títulos.
 * `truncated`: la lectura se detuvo antes del final (CSV con más filas de las que se leen; csv.ts).
 */
export function buildImportTable(
  rawRows: readonly (readonly string[])[],
  { truncated = false }: { truncated?: boolean } = {},
): ImportTable {
  const filled: ImportRow[] = []
  rawRows.forEach((cells, index) => {
    if (!isBlankRow(cells)) filled.push({ row: index + 1, cells: cells.map(unescapeCell) })
  })
  const [header, ...rows] = filled
  if (!header) throw new ImportFileError('El archivo está vacío.')
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new ImportFileError(tooManyRowsMessage(rows.length, !truncated))
  }
  if (truncated) {
    // Se leyeron todas las filas permitidas y todavía había más: casi todas vacías. No se importa a medias.
    throw new ImportFileError(
      'El archivo tiene demasiadas filas vacías entre los datos. Bórralas, guarda el archivo e intenta otra vez.',
    )
  }
  if (rows.length === 0) {
    throw new ImportFileError(
      'El archivo solo tiene la fila de títulos. Agrega tus contactos debajo, uno por fila.',
    )
  }
  const columnCount = Math.max(header.cells.length, ...rows.map((item) => item.cells.length))
  return {
    headers: Array.from({ length: columnCount }, (_, index) => header.cells[index]?.trim() ?? ''),
    headerRow: header.row,
    rows,
    columnCount,
  }
}

/** Texto de una celda tal como vino (sin espacios a los lados), o '' si la columna no existe en esa fila. */
export function cellText(row: ImportRow, column: number | null): string {
  if (column === null) return ''
  return row.cells[column]?.trim() ?? ''
}
