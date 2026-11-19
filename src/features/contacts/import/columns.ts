// Columnas de la importación de contactos: qué datos se pueden traer de un archivo y cómo se reconocen los
// títulos de la primera fila ("Teléfono", "telefono", "Celular", "Phone"…). Código puro, sin React.

export const IMPORT_FIELDS = [
  { key: 'first_name', label: 'Nombre', required: true, maxLength: 100 },
  { key: 'last_name', label: 'Apellidos', required: false, maxLength: 100 },
  { key: 'company_name', label: 'Empresa', required: false, maxLength: 150 },
  { key: 'email', label: 'Correo', required: false, maxLength: 254 },
  { key: 'phone', label: 'Teléfono', required: false, maxLength: null },
  { key: 'source', label: 'Origen', required: false, maxLength: null },
  { key: 'notes', label: 'Notas', required: false, maxLength: 5000 },
] as const

export type ImportField = (typeof IMPORT_FIELDS)[number]['key']

/** Para cada dato, el índice de la columna del archivo que lo trae (0 = A), o null si no se importa. */
export type ColumnMapping = Record<ImportField, number | null>

export const EMPTY_MAPPING: ColumnMapping = {
  first_name: null,
  last_name: null,
  company_name: null,
  email: null,
  phone: null,
  source: null,
  notes: null,
}

export function fieldLabel(field: string): string {
  return IMPORT_FIELDS.find((item) => item.key === field)?.label ?? field
}

/** Texto comparable: minúsculas, sin acentos, sin "(opcional)", sin signos y con un solo espacio. */
export function normalizeLabel(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

// Títulos que se reconocen solos (ya normalizados con normalizeLabel). Si un título no está aquí, la persona
// elige la columna a mano en el paso 2.
const HEADER_SYNONYMS: Record<ImportField, string[]> = {
  first_name: [
    'nombre',
    'nombres',
    'primer nombre',
    'nombre completo',
    'name',
    'first name',
    'firstname',
    'given name',
    'full name',
  ],
  last_name: ['apellido', 'apellidos', 'last name', 'lastname', 'surname', 'family name'],
  company_name: ['empresa', 'compania', 'company', 'company name', 'negocio'],
  email: ['correo', 'correos', 'correo electronico', 'email', 'e mail', 'mail', 'email address'],
  phone: [
    'telefono',
    'tel',
    'celular',
    'cel',
    'movil',
    'whatsapp',
    'telefono celular',
    'telefono movil',
    'numero de telefono',
    'phone',
    'phone number',
    'mobile',
  ],
  source: ['origen', 'fuente', 'como llego', 'como nos conocio', 'source'],
  notes: ['notas', 'nota', 'comentarios', 'comentario', 'observaciones', 'notes'],
}

const SYNONYM_INDEX = new Map<string, ImportField>(
  (Object.entries(HEADER_SYNONYMS) as [ImportField, string[]][]).flatMap(([field, names]) =>
    names.map((name) => [name, field] as const),
  ),
)

/** Dato que corresponde a un título de columna, o null si no se reconoce. */
export function fieldForHeader(header: string): ImportField | null {
  return SYNONYM_INDEX.get(normalizeLabel(header)) ?? null
}

/**
 * Relaciona los títulos de la primera fila con los datos de un contacto. Cada dato toma la primera columna que
 * lo nombra y cada columna se usa una sola vez.
 */
export function autoMapColumns(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = { ...EMPTY_MAPPING }
  headers.forEach((header, index) => {
    const field = fieldForHeader(header)
    if (field && mapping[field] === null) mapping[field] = index
  })
  return mapping
}

/** Letra de la columna como en Excel: 0 → A, 25 → Z, 26 → AA. */
export function columnLetter(index: number): string {
  let n = index + 1
  let letters = ''
  while (n > 0) {
    const rest = (n - 1) % 26
    letters = String.fromCharCode(65 + rest) + letters
    n = Math.floor((n - 1) / 26)
  }
  return letters
}

/** "Columna B · Correo" o "Columna C (sin título)". */
export function columnName(headers: string[], index: number): string {
  const title = headers[index]?.trim()
  return title
    ? `Columna ${columnLetter(index)} · ${title}`
    : `Columna ${columnLetter(index)} (sin título)`
}

export type MappingErrors = Partial<Record<ImportField, string>>

/** Nombre obligatorio y ninguna columna elegida para dos datos. */
export function validateMapping(mapping: ColumnMapping): MappingErrors {
  const errors: MappingErrors = {}
  if (mapping.first_name === null) errors.first_name = 'Elige la columna que trae el nombre.'
  const used = new Map<number, ImportField>()
  for (const { key } of IMPORT_FIELDS) {
    const column = mapping[key]
    if (column === null) continue
    const other = used.get(column)
    if (other) {
      errors[key] = `Esa columna ya está elegida para ${fieldLabel(other)}.`
    } else {
      used.set(column, key)
    }
  }
  return errors
}
