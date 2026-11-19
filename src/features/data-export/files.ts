import type { Sheet } from 'write-excel-file/browser'

import {
  EXPORT_ENTITY_LABELS,
  type ExportEntity,
  type ExportFormat,
} from '@/features/data-export/catalogs'
import type { ExportCell, ExportTable } from '@/features/data-export/rows'
import { escapeFormula, toCsv } from '@/lib/csv'
import { businessTimeZone, dayKeyInZone } from '@/lib/datetime'

// Tablas → archivos (Excel con una hoja por entidad, o un CSV por entidad), armados en el navegador. Nada pasa por
// un servidor; la descarga la hace src/lib/download.ts.

export const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const CSV_MIME_TYPE = 'text/csv;charset=utf-8'
export const MONEY_FORMAT = '#,##0.00'

const MAX_SLUG_LENGTH = 60

/** "Taller Mecánico Díaz & Hijos" → "taller-mecanico-diaz-hijos": ASCII en minúsculas con guiones. */
export function exportSlug(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/, '')
  return slug || 'negocio'
}

/**
 * cierreflow-<negocio>-<aaaa-mm-dd>.xlsx, o cierreflow-<negocio>-<entidad>-<aaaa-mm-dd>.csv. La fecha es la del
 * día en la zona horaria del negocio.
 */
export function exportFileName({
  businessName,
  format,
  entity,
  now = new Date(),
  timeZone = businessTimeZone(),
}: {
  businessName: string
  format: ExportFormat
  /** Solo para CSV (un archivo por entidad). */
  entity?: ExportEntity
  now?: Date
  timeZone?: string
}): string {
  const parts = ['cierreflow', exportSlug(businessName)]
  if (entity) parts.push(EXPORT_ENTITY_LABELS[entity].fileName)
  parts.push(dayKeyInZone(now, timeZone))
  return `${parts.join('-')}.${format}`
}

/** Celda → texto de CSV. Un monto va sin separador de miles y con dos decimales (12500.00). */
function csvText(cell: ExportCell, money: boolean): string {
  if (cell === null) return ''
  if (typeof cell === 'number') return money ? cell.toFixed(2) : String(cell)
  return cell
}

/** Tabla → CSV (UTF-8 con BOM, CRLF; cada celda protegida contra fórmulas por toCsv). */
export function tableToCsv(table: ExportTable): string {
  return toCsv([
    table.columns.map((column) => column.header),
    ...table.rows.map((row) =>
      row.map((cell, index) => csvText(cell, table.columns[index]?.money ?? false)),
    ),
  ])
}

export function csvBlob(table: ExportTable): Blob {
  return new Blob([tableToCsv(table)], { type: CSV_MIME_TYPE })
}

type XlsxCell = Sheet<Blob>['data'][number][number]

/**
 * Celda de Excel. Los textos van como celdas de texto, que Excel nunca evalúa como fórmula; aun así se les aplica
 * la misma protección que al CSV (apóstrofo antes de = + - @, docs/SECURITY.md §7), por consistencia entre los
 * dos formatos y para que el texto siga siendo inofensivo si la persona guarda la hoja como CSV o lo copia a otra
 * hoja. Los montos van como número con formato #,##0.00.
 */
function xlsxCell(cell: ExportCell, money: boolean): XlsxCell {
  if (cell === null || cell === '') return null
  if (typeof cell === 'number') {
    return money
      ? { value: cell, type: Number, format: MONEY_FORMAT }
      : { value: cell, type: Number }
  }
  return { value: escapeFormula(cell), type: String }
}

/** Tablas → hojas de write-excel-file: títulos en negritas, fila de títulos fija y anchos por columna. */
export function xlsxSheets(tables: readonly ExportTable[]): Sheet<Blob>[] {
  return tables.map((table) => ({
    sheet: table.title,
    data: [
      table.columns.map((column): XlsxCell => ({
        value: column.header,
        type: String,
        fontWeight: 'bold',
      })),
      ...table.rows.map((row) =>
        row.map((cell, index) => xlsxCell(cell, table.columns[index]?.money ?? false)),
      ),
    ],
    columns: table.columns.map((column) => ({ width: column.width })),
    stickyRowsCount: 1,
  }))
}

/** Libro de Excel con una hoja por tabla. write-excel-file se carga solo cuando hace falta. */
export async function buildXlsx(tables: readonly ExportTable[]): Promise<Blob> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  return writeXlsxFile(xlsxSheets(tables)).toBlob()
}
