import { parseCsv } from '@/features/contacts/import/csv'
import {
  ImportFileError,
  MAX_IMPORT_BYTES,
  type ImportTable,
} from '@/features/contacts/import/table'
import { readXlsx, XLS_NOT_SUPPORTED } from '@/features/contacts/import/xlsx'

export const ACCEPTED_FILE_TYPES =
  '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export type ImportFileKind = 'csv' | 'xlsx'

/** Tipo de archivo por su extensión, o un error claro si no es CSV ni .xlsx. */
export function importFileKind(name: string): ImportFileKind {
  const extension = /\.([^.]+)$/.exec(name.toLowerCase())?.[1] ?? ''
  if (extension === 'csv' || extension === 'txt') return 'csv'
  if (extension === 'xlsx') return 'xlsx'
  if (extension === 'xls') throw new ImportFileError(XLS_NOT_SUPPORTED)
  throw new ImportFileError(
    'Sube un archivo de Excel (.xlsx) o CSV. Otros formatos no se pueden leer.',
  )
}

/** Lee el archivo que eligió la persona (en su navegador; nada se sube hasta revisar). */
export async function readImportFile(file: File): Promise<ImportTable> {
  const kind = importFileKind(file.name)
  if (file.size === 0) throw new ImportFileError('El archivo está vacío.')
  if (file.size > MAX_IMPORT_BYTES) {
    throw new ImportFileError(
      'El archivo pesa más de 5 MB. Quita columnas que no necesites o divídelo en partes.',
    )
  }
  if (kind === 'xlsx') return readXlsx(file)
  return parseCsv(new Uint8Array(await file.arrayBuffer()))
}
