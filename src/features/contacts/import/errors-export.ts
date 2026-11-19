import { normalizeLabel } from '@/features/contacts/import/columns'
import { toCsv } from '@/features/contacts/import/csv'
import type { ImportRowHint } from '@/features/contacts/import/normalize'
import { describeRowResult, type ImportRowView } from '@/features/contacts/import/result'
import type { ImportTable } from '@/features/contacts/import/table'

const REASON_HEADER = 'Motivo'

/**
 * CSV con las filas que no se importaron (duplicadas, con error o de una parte que falló): las mismas columnas
 * del archivo original y una columna "Motivo" al final, para corregirlas y volver a subir el archivo. Si el
 * archivo ya traía "Motivo" (era una descarga anterior), se reemplaza su contenido en lugar de agregar otra. Las
 * celdas se protegen contra fórmulas (toCsv). `result.rows` va en el mismo orden que `table.rows`.
 */
export function errorRowsCsv(
  table: ImportTable,
  result: { rows: readonly ImportRowView[] },
  hints: readonly ImportRowHint[],
): string {
  const existing = table.headers.findIndex(
    (header) => normalizeLabel(header) === normalizeLabel(REASON_HEADER),
  )
  const reasonColumn = existing === -1 ? table.columnCount : existing
  const width = Math.max(table.columnCount, reasonColumn + 1)
  const header = Array.from({ length: width }, (_, column) => table.headers[column] ?? '')
  header[reasonColumn] = REASON_HEADER
  const lines: string[][] = [header]
  result.rows.forEach((rowResult, index) => {
    if (rowResult.status === 'ready' || rowResult.status === 'imported') return
    const source = table.rows[index]
    if (!source) return
    const cells = Array.from({ length: width }, (_, column) => source.cells[column] ?? '')
    cells[reasonColumn] = describeRowResult(rowResult, hints[index])
    lines.push(cells)
  })
  return toCsv(lines)
}

/** "contactos.xlsx" → "contactos-filas-con-error.csv" (sin repetir el sufijo al corregir una descarga). */
export function errorRowsFileName(fileName: string): string {
  const base =
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/-filas-con-error$/, '')
      .trim() || 'contactos'
  return `${base}-filas-con-error.csv`
}
