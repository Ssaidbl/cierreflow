import { CONTACT_SOURCES, type ContactSource } from '@/features/contacts/catalogs'
import {
  IMPORT_FIELDS,
  normalizeLabel,
  type ColumnMapping,
  type ImportField,
} from '@/features/contacts/import/columns'
import { cellText, type ImportTable } from '@/features/contacts/import/table'
import { normalizePhone } from '@/lib/phone'

// Limpieza de cada fila antes de mandarla a public.import_contacts. La base vuelve a validar y normalizar todo;
// lo que aquí no se reconoce se manda tal cual para que la base lo marque como error con su motivo.

// "5.51E+09", "5,51E+09": Excel guardó el teléfono como número y al pasarlo a CSV lo escribió en notación
// científica. Los dígitos que faltan ya no se pueden recuperar.
const SCIENTIFIC = /^[+-]?\d+(?:[.,]\d+)?e[+-]?\d+$/i
// Un número entero que Excel escribió con decimales ("5512345678.0").
const INTEGER_WITH_ZEROS = /^(\d+)\.0+$/
// Prefijos que se marcaban antes de 2019 para llamar a un celular de México: 044 (local) y 045 (larga
// distancia) + 10 dígitos, o 52 1 + 10 dígitos desde el extranjero.
const MX_OLD_MOBILE = /^0(?:44|45)(\d{10})$/
const MX_OLD_INTERNATIONAL = /^\+?521(\d{10})$/
const SEPARATORS = /[\s().-]/g

export type PhoneResult = {
  /**
   * E.164 si se reconoció; si no, el texto sin "+", para que la base lo marque como no válido (con el "+", un
   * número con un dígito de menos como "+52 55 1234 567" pasaría su revisión de formato). null = vacío.
   */
  value: string | null
  /** Excel lo cambió a notación científica. */
  scientific: boolean
}

export function normalizeImportPhone(input: string): PhoneResult {
  const text = input.trim()
  if (!text) return { value: null, scientific: false }
  if (SCIENTIFIC.test(text)) return { value: text, scientific: true }
  const cleaned = text.replace(INTEGER_WITH_ZEROS, '$1')
  const digits = cleaned.replace(SEPARATORS, '')
  const oldMobile = MX_OLD_MOBILE.exec(digits) ?? MX_OLD_INTERNATIONAL.exec(digits)
  const candidate = oldMobile?.[1] ? `+52${oldMobile[1]}` : cleaned
  return { value: normalizePhone(candidate) ?? text.replaceAll('+', ''), scientific: false }
}

export function normalizeImportEmail(input: string): string | null {
  const email = input.trim().toLowerCase()
  return email === '' ? null : email
}

const SOURCE_INDEX = new Map<string, ContactSource>(
  (Object.entries(CONTACT_SOURCES) as [ContactSource, string][]).flatMap(([code, label]) => [
    [normalizeLabel(label), code] as const,
    [normalizeLabel(code), code] as const,
  ]),
)

/**
 * Origen escrito en el archivo → código de la base. Acepta el nombre en español de la lista ("Recomendación",
 * "visitó el negocio") o el código ("walk_in"), sin importar mayúsculas ni acentos. Si no se reconoce, se manda
 * tal cual y la base lo marca como "origen no reconocido".
 */
export function normalizeImportSource(input: string): string | null {
  const text = input.trim()
  if (!text) return null
  return SOURCE_INDEX.get(normalizeLabel(text)) ?? text
}

/** Una fila tal como la recibe public.import_contacts. */
export type ImportRowPayload = { row: number } & Partial<Record<ImportField, string>> & {
    /**
     * La fila repite el correo o el teléfono de esta fila anterior del archivo (lo encuentra el navegador, que ve el
     * archivo completo; la base solo ve cada parte). Se manda sin datos: la base solo la cuenta como duplicada.
     */
    duplicate_of_row?: number
    duplicate_field?: 'email' | 'phone'
  }

/** Datos de una fila que la interfaz necesita aparte de lo que devuelve la base. */
export type ImportRowHint = {
  /** "Nombre Apellidos" según el archivo, para la tabla de revisión. */
  name: string
  phoneScientific: boolean
}

export type PreparedImport = { payload: ImportRowPayload[]; hints: ImportRowHint[] }

/** Todas las filas con datos del archivo, en orden, ya limpias, con su número de fila. */
export function prepareImport(table: ImportTable, mapping: ColumnMapping): PreparedImport {
  const payload: ImportRowPayload[] = []
  const hints: ImportRowHint[] = []
  for (const row of table.rows) {
    const item: ImportRowPayload = { row: row.row }
    let phoneScientific = false
    for (const { key } of IMPORT_FIELDS) {
      const raw = cellText(row, mapping[key])
      let value: string | null = raw === '' ? null : raw
      if (key === 'email') value = normalizeImportEmail(raw)
      else if (key === 'source') value = normalizeImportSource(raw)
      else if (key === 'phone') {
        const phone = normalizeImportPhone(raw)
        value = phone.value
        phoneScientific = phone.scientific
      }
      if (value !== null) item[key] = value
    }
    payload.push(item)
    hints.push({
      name: [cellText(row, mapping.first_name), cellText(row, mapping.last_name)]
        .filter(Boolean)
        .join(' '),
      phoneScientific,
    })
  }
  return { payload, hints }
}
