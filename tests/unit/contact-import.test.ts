import { readSheet } from 'read-excel-file/browser'
import writeXlsxFile from 'write-excel-file/universal'
import { describe, expect, it } from 'vitest'

import {
  autoMapColumns,
  columnLetter,
  columnName,
  EMPTY_MAPPING,
  validateMapping,
} from '@/features/contacts/import/columns'
import {
  csvTemplate,
  decodeCsvBytes,
  detectDelimiter,
  escapeFormula,
  parseCsv,
  parseCsvText,
  toCsv,
} from '@/features/contacts/import/csv'
import { errorRowsCsv, errorRowsFileName } from '@/features/contacts/import/errors-export'
import {
  normalizeImportEmail,
  normalizeImportPhone,
  normalizeImportSource,
  prepareImport,
} from '@/features/contacts/import/normalize'
import { importFileKind } from '@/features/contacts/import/read-file'
import {
  describeRowResult,
  importResultSchema,
  planExceededMessage,
  planSummary,
  type ImportResult,
} from '@/features/contacts/import/result'
import {
  buildImportTable,
  ImportFileError,
  tooManyRowsMessage,
} from '@/features/contacts/import/table'
import {
  readXlsx,
  sheetCellToText,
  XLSX_READ_ERROR,
  xlsxTemplate,
} from '@/features/contacts/import/xlsx'
import { describeAuditEntry, type AuditEntry } from '@/features/settings/audit'

const utf8 = (text: string) => new TextEncoder().encode(text)
const BOM = [0xef, 0xbb, 0xbf]

/** Texto → bytes en Windows-1252 (los caracteres de prueba están todos en Latin-1). */
function windows1252(text: string): Uint8Array {
  return Uint8Array.from(text, (char) => {
    const code = char.charCodeAt(0)
    if (code > 0xff) throw new Error(`"${char}" no está en Latin-1`)
    return code
  })
}

async function fileError(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    if (error instanceof ImportFileError) return error.message
    throw error
  }
  throw new Error('Se esperaba un ImportFileError')
}

describe('CSV: lectura', () => {
  it('UTF-8 con BOM: quita el BOM y conserva los acentos', async () => {
    const bytes = Uint8Array.from([
      ...BOM,
      ...utf8('Nombre,Teléfono\r\nJosé Ñúñez,55 1234 5678\r\n'),
    ])
    expect(decodeCsvBytes(bytes).startsWith('Nombre')).toBe(true)
    const table = await parseCsv(bytes)
    expect(table.headers).toEqual(['Nombre', 'Teléfono'])
    expect(table.rows).toEqual([{ row: 2, cells: ['José Ñúñez', '55 1234 5678'] }])
  })

  it('Windows-1252 (CSV de Excel en Windows): los acentos se leen bien', async () => {
    const table = await parseCsv(windows1252('Nombre;Compañía\r\nMaría Peña;Café Ñandú\r\n'))
    expect(table.headers).toEqual(['Nombre', 'Compañía'])
    expect(table.rows[0]?.cells).toEqual(['María Peña', 'Café Ñandú'])
  })

  it('separador ";" (Excel en español), coma y salto de línea entre comillas', async () => {
    const text =
      'Nombre;Empresa;Notas\n' +
      'Ana;"Refacciones, S.A.";"Primera línea\nsegunda línea"\n' +
      'Luis;Taller;"Dijo ""hola"""\n'
    expect(detectDelimiter(text)).toBe(';')
    const table = await parseCsvText(text)
    expect(table.rows).toEqual([
      { row: 2, cells: ['Ana', 'Refacciones, S.A.', 'Primera línea\nsegunda línea'] },
      { row: 3, cells: ['Luis', 'Taller', 'Dijo "hola"'] },
    ])
  })

  it('coma entre comillas con separador ","', async () => {
    const table = await parseCsvText('Nombre,Empresa\n"Pérez, Juan","Autos, S.A."\n')
    expect(table.rows[0]?.cells).toEqual(['Pérez, Juan', 'Autos, S.A.'])
  })

  it('salta filas vacías y conserva el número de fila de la hoja', async () => {
    const table = await parseCsvText('Nombre,Correo\n\nAna,a@example.com\n,,\n  ,\nLuis,\n,,\n')
    expect(table.headerRow).toBe(1)
    expect(table.rows.map((row) => row.row)).toEqual([3, 6])
  })

  it('una sola columna (sin separador)', async () => {
    const table = await parseCsvText('Nombre\nAna\n"Luis"\n')
    expect(table.headers).toEqual(['Nombre'])
    expect(table.rows.map((row) => row.cells)).toEqual([['Ana'], ['Luis']])
  })

  it('archivo vacío, solo títulos o comillas sin cerrar: mensajes claros', async () => {
    expect(await fileError(parseCsvText(''))).toBe('El archivo está vacío.')
    expect(await fileError(parseCsvText('Nombre,Correo\n,\n'))).toContain(
      'solo tiene la fila de títulos',
    )
    expect(await fileError(parseCsvText('Nombre,Notas\nAna,"sin cerrar\n'))).toContain(
      'comillas sin cerrar',
    )
  })

  it('quita el apóstrofo que pone la descarga de filas con error ("\'+52…" → "+52…")', async () => {
    const table = await parseCsvText("Nombre,Teléfono,Notas\nAna,'+52 55 1234 5678,'normal\n")
    expect(table.rows[0]?.cells).toEqual(['Ana', '+52 55 1234 5678', "'normal"])
  })
})

describe('límite de 1,000 filas', () => {
  const csv = (rows: number) =>
    ['Nombre', ...Array.from({ length: rows }, (_, i) => `Persona ${i + 1}`)].join('\n')

  it('1,000 filas con datos se aceptan', async () => {
    const table = await parseCsvText(csv(1000))
    expect(table.rows).toHaveLength(1000)
    expect(table.rows.at(-1)?.row).toBe(1001)
  })

  it('1,001 filas: error antes de llamar a la base', async () => {
    expect(await fileError(parseCsvText(csv(1001)))).toBe(
      'El archivo tiene 1,001 filas con datos; el máximo es 1,000 por importación. Divídelo en partes.',
    )
  })

  it('un CSV enorme se deja de leer y se dice "más de 1,000"', async () => {
    expect(await fileError(parseCsvText(csv(50_000)))).toBe(
      'El archivo tiene más de 1,000 filas con datos; el máximo es 1,000 por importación. Divídelo en partes.',
    )
  })

  it('muchas filas vacías intercaladas: no se importa a medias', async () => {
    const text = `Nombre\nAna\n${'\n,\n'.repeat(1100)}Luis\n`
    expect(await fileError(parseCsvText(text))).toContain('demasiadas filas vacías')
  })

  it('Excel: se cuenta el total exacto', () => {
    const rows = [['Nombre'], ...Array.from({ length: 1200 }, () => ['Ana'])]
    expect(() => buildImportTable(rows)).toThrow(tooManyRowsMessage(1200))
    expect(tooManyRowsMessage(1200)).toBe(
      'El archivo tiene 1,200 filas con datos; el máximo es 1,000 por importación. Divídelo en partes.',
    )
  })
})

describe('relacionar columnas', () => {
  it('reconoce títulos en español e inglés, sin importar mayúsculas ni acentos', () => {
    const headers = [
      'NOMBRE',
      'Apellido(s)',
      'Compañía',
      'E-mail',
      'Celular',
      '¿Cómo llegó?',
      'Comentarios',
      'Otra cosa',
    ]
    expect(autoMapColumns(headers)).toEqual({
      first_name: 0,
      last_name: 1,
      company_name: 2,
      email: 3,
      phone: 4,
      source: 5,
      notes: 6,
    })
    expect(
      autoMapColumns(['First Name', 'Last Name', 'Company', 'Email', 'Phone', 'Source', 'Notes']),
    ).toEqual({
      first_name: 0,
      last_name: 1,
      company_name: 2,
      email: 3,
      phone: 4,
      source: 5,
      notes: 6,
    })
    expect(
      autoMapColumns(['Teléfono', 'Móvil', 'WhatsApp', 'Correo electrónico', 'Fuente']),
    ).toEqual({ ...EMPTY_MAPPING, phone: 0, email: 3, source: 4 })
  })

  it('la plantilla se reconoce completa', async () => {
    const table = await parseCsvText(`${csvTemplate()}Ana,,,,,,\n`)
    const mapping = autoMapColumns(table.headers)
    expect(Object.values(mapping)).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it('el nombre es obligatorio y una columna no se usa dos veces', () => {
    expect(validateMapping(EMPTY_MAPPING)).toEqual({
      first_name: 'Elige la columna que trae el nombre.',
    })
    expect(validateMapping({ ...EMPTY_MAPPING, first_name: 0, last_name: 0 })).toEqual({
      last_name: 'Esa columna ya está elegida para Nombre.',
    })
  })

  it('letras y nombres de columna como en Excel', () => {
    expect([0, 25, 26, 27, 701, 702].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA'])
    expect(columnName(['Nombre', ''], 0)).toBe('Columna A · Nombre')
    expect(columnName(['Nombre', ''], 1)).toBe('Columna B (sin título)')
  })
})

describe('normalización', () => {
  it.each([
    ['55 1234 5678', '+525512345678'],
    ['+52 1 55 1234 5678', '+525512345678'],
    ['5215512345678', '+525512345678'],
    ['044 55 1234 5678', '+525512345678'],
    ['045 33 1234 5678', '+523312345678'],
    ['5512345678.0', '+525512345678'],
    ['+1 415 555 0100', '+14155550100'],
  ])('teléfono "%s" → %s', (input, expected) => {
    expect(normalizeImportPhone(input)).toEqual({ value: expected, scientific: false })
  })

  it('teléfono guardado como número en Excel (5512345678)', () => {
    expect(sheetCellToText(5512345678)).toBe('5512345678')
    expect(normalizeImportPhone(sheetCellToText(5512345678)).value).toBe('+525512345678')
    expect(sheetCellToText(525512345678)).toBe('525512345678')
  })

  it('notación científica: se manda tal cual y se avisa', () => {
    expect(normalizeImportPhone('5.51234568E+09')).toEqual({
      value: '5.51234568E+09',
      scientific: true,
    })
    expect(normalizeImportPhone('5,51E+09').scientific).toBe(true)
  })

  it('teléfono que no se reconoce: se manda sin "+" para que la base lo marque como no válido', () => {
    expect(normalizeImportPhone('123')).toEqual({ value: '123', scientific: false })
    expect(normalizeImportPhone('   ')).toEqual({ value: null, scientific: false })
    // Un dígito de menos: con el "+" pasaría el formato E.164 de la base (+ y 8 a 15 dígitos).
    const shortMx = normalizeImportPhone('+52 55 1234 567')
    expect(shortMx.value).toBe('52 55 1234 567')
    expect(shortMx.value?.replace(/[\s().-]/g, '')).not.toMatch(/^\+[1-9][0-9]{7,14}$/)
  })

  it('correo en minúsculas y sin espacios', () => {
    expect(normalizeImportEmail('  Ana.Demo@Example.COM ')).toBe('ana.demo@example.com')
    expect(normalizeImportEmail('  ')).toBeNull()
  })

  it('origen: nombre en español o código, sin importar mayúsculas ni acentos', () => {
    expect(normalizeImportSource('Recomendación')).toBe('referral')
    expect(normalizeImportSource('recomendacion')).toBe('referral')
    expect(normalizeImportSource('VISITÓ EL NEGOCIO')).toBe('walk_in')
    expect(normalizeImportSource('Redes  sociales')).toBe('social_media')
    expect(normalizeImportSource('whatsapp')).toBe('whatsapp')
    expect(normalizeImportSource('walk_in')).toBe('walk_in')
    expect(normalizeImportSource('Facebook')).toBe('Facebook')
    expect(normalizeImportSource('')).toBeNull()
  })

  it('prepareImport: todas las filas con datos, con su número de fila y solo los datos elegidos', async () => {
    const table = await parseCsvText(
      'Nombre,Apellidos,Correo,Teléfono,Origen,Ignorada\n' +
        'Ana,Demo,ANA@EXAMPLE.COM,55 1234 5678,Llamada,x\n' +
        ',,,,,solo esta\n' +
        'Luis,,,5.51E+09,,\n',
    )
    const mapping = autoMapColumns(table.headers)
    const { payload, hints } = prepareImport(table, mapping)
    expect(payload).toEqual([
      {
        row: 2,
        first_name: 'Ana',
        last_name: 'Demo',
        email: 'ana@example.com',
        phone: '+525512345678',
        source: 'phone',
      },
      { row: 3 },
      { row: 4, first_name: 'Luis', phone: '5.51E+09' },
    ])
    expect(hints).toEqual([
      { name: 'Ana Demo', phoneScientific: false },
      { name: '', phoneScientific: false },
      { name: 'Luis', phoneScientific: true },
    ])
  })
})

describe('resultado de la base en palabras', () => {
  it.each([
    [{ status: 'ready' }, 'Lista'],
    [{ status: 'imported' }, 'Importada'],
    [
      { status: 'duplicate_file', field: 'email', of_row: 2 },
      'Duplicada en el archivo (igual a la fila 2, por correo)',
    ],
    [
      { status: 'duplicate_file', field: 'phone', of_row: 5 },
      'Duplicada en el archivo (igual a la fila 5, por teléfono)',
    ],
    [{ status: 'duplicate_existing', field: 'email' }, 'Ya existe en tus contactos (mismo correo)'],
    [
      { status: 'duplicate_existing', field: 'phone' },
      'Ya existe en tus contactos (mismo teléfono)',
    ],
    [{ status: 'duplicate_existing' }, 'Ya existe en tus contactos'],
    [
      { status: 'invalid', field: 'first_name', code: 'required' },
      'Error: el nombre es obligatorio',
    ],
    [
      { status: 'invalid', field: 'notes', code: 'too_long' },
      'Error: texto demasiado largo en Notas (máximo 5,000 caracteres)',
    ],
    [{ status: 'invalid', field: 'email', code: 'invalid' }, 'Error: correo no válido'],
    [{ status: 'invalid', field: 'phone', code: 'invalid' }, 'Error: teléfono no válido'],
    [{ status: 'invalid', field: 'source', code: 'invalid' }, 'Error: origen no reconocido'],
    [{ status: 'invalid', code: 'invalid' }, 'Error: algún dato no es válido'],
  ] as const)('%o → "%s"', (row, text) => {
    expect(describeRowResult({ row: 2, ...row })).toBe(text)
  })

  it('teléfono en notación científica: explica cómo arreglarlo', () => {
    expect(
      describeRowResult(
        { row: 4, status: 'invalid', field: 'phone', code: 'invalid' },
        { name: 'Luis', phoneScientific: true },
      ),
    ).toBe(
      'Error: teléfono no válido. Excel cambió el teléfono a notación científica: guarda esa columna como texto',
    )
  })

  it('el plan: resumen y mensaje cuando no cabe', () => {
    const plan = { max_contacts: 500, active_contacts: 495, new_contacts: 12, exceeds: true }
    expect(planSummary(plan)).toBe(
      'Tu plan permite hasta 500 contactos. Tienes 495 y este archivo agregaría 12.',
    )
    expect(planExceededMessage(plan)).toBe(
      'Tu plan permite hasta 500 contactos. Tienes 495 y el archivo trae 12 nuevos: puedes importar 5 como máximo. Quita filas del archivo y vuelve a subirlo.',
    )
    expect(planSummary({ ...plan, max_contacts: null })).toBe(
      'Tu plan no tiene límite de contactos. Tienes 495 y este archivo agregaría 12.',
    )
  })

  it('valida la forma de la respuesta', () => {
    expect(importResultSchema.safeParse({ rows: [] }).success).toBe(false)
  })
})

describe('descarga de filas con error', () => {
  it('protege las celdas que empiezan con = + - @', () => {
    expect(['=1+1', '+52 55', '-3', '@SUMA(A1)', '\tx', 'Ana', ''].map(escapeFormula)).toEqual([
      "'=1+1",
      "'+52 55",
      "'-3",
      "'@SUMA(A1)",
      "'\tx",
      'Ana',
      '',
    ])
    expect(toCsv([['=HYPERLINK("http://x")', 'a,b']])).toBe(
      '\uFEFF"\'=HYPERLINK(""http://x"")","a,b"\r\n',
    )
  })

  it('columnas originales + Motivo, solo duplicadas y con error', async () => {
    const table = await parseCsvText(
      'Nombre,Correo,Teléfono\n' +
        'Ana,ana@example.com,55 1234 5678\n' +
        '=cmd,ana@example.com,+52 55 1234 5678\n' +
        ',x@example.com,\n',
    )
    const result: ImportResult = {
      import_id: '00000000-0000-4000-8000-000000000000',
      dry_run: false,
      replayed: false,
      total_rows: 3,
      imported: 1,
      ready: 0,
      duplicates: 1,
      invalid: 1,
      plan: { max_contacts: 500, active_contacts: 1, new_contacts: 1, exceeds: false },
      rows: [
        { row: 2, status: 'imported' },
        { row: 3, status: 'duplicate_file', field: 'email', of_row: 2 },
        { row: 4, status: 'invalid', field: 'first_name', code: 'required' },
      ],
    }
    const { hints } = prepareImport(table, autoMapColumns(table.headers))
    expect(errorRowsCsv(table, result, hints)).toBe(
      '\uFEFFNombre,Correo,Teléfono,Motivo\r\n' +
        '\'=cmd,ana@example.com,\'+52 55 1234 5678,"Duplicada en el archivo (igual a la fila 2, por correo)"\r\n' +
        ',x@example.com,,Error: el nombre es obligatorio\r\n',
    )
    expect(errorRowsFileName('Clientes 2026.xlsx')).toBe('Clientes 2026-filas-con-error.csv')
    expect(errorRowsFileName('Clientes-filas-con-error.csv')).toBe('Clientes-filas-con-error.csv')
  })

  it('al volver a subir una descarga de errores, "Motivo" se reemplaza (no se agrega otra columna)', async () => {
    const table = await parseCsvText(
      'Nombre,Correo,Motivo\nCarla,correo-invalido,Error: correo no válido\n',
    )
    const result: ImportResult = {
      import_id: null,
      dry_run: true,
      replayed: false,
      total_rows: 1,
      imported: 0,
      ready: 0,
      duplicates: 0,
      invalid: 1,
      plan: { max_contacts: null, active_contacts: 0, new_contacts: 0, exceeds: false },
      rows: [{ row: 2, status: 'invalid', field: 'email', code: 'invalid' }],
    }
    expect(errorRowsCsv(table, result, [])).toBe(
      '\uFEFFNombre,Correo,Motivo\r\nCarla,correo-invalido,Error: correo no válido\r\n',
    )
  })
})

describe('Excel (.xlsx)', () => {
  it('ida y vuelta: un archivo hecho con write-excel-file se lee con readXlsx', async () => {
    const blob = await writeXlsxFile([
      [null, null],
      ['Nombre', 'Teléfono', 'Correo', 'Alta'],
      [
        'José Ñúñez',
        5512345678,
        'JOSE@example.com',
        { value: new Date(Date.UTC(2026, 0, 2)), format: 'dd/mm/yyyy' },
      ],
      [null, null, null, null],
      ['Ana', '044 55 1234 5679', null, null],
    ]).toBlob()
    const table = await readXlsx(blob)
    expect(table.headerRow).toBe(2)
    expect(table.headers).toEqual(['Nombre', 'Teléfono', 'Correo', 'Alta'])
    expect(table.rows).toEqual([
      { row: 3, cells: ['José Ñúñez', '5512345678', 'JOSE@example.com', '2026-01-02'] },
      { row: 5, cells: ['Ana', '044 55 1234 5679', '', ''] },
    ])
    const { payload } = prepareImport(table, autoMapColumns(table.headers))
    expect(payload).toEqual([
      { row: 3, first_name: 'José Ñúñez', phone: '+525512345678', email: 'jose@example.com' },
      { row: 5, first_name: 'Ana', phone: '+525512345679' },
    ])
  })

  it('plantilla de Excel: solo la fila de títulos en la primera hoja, que se reconoce completa', async () => {
    const blob = await xlsxTemplate()
    const rows = await readSheet(blob)
    expect(rows).toEqual([
      ['Nombre', 'Apellidos', 'Empresa', 'Correo', 'Teléfono', 'Origen', 'Notas'],
    ])
    expect(Object.values(autoMapColumns(rows[0] as string[]))).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(await fileError(readXlsx(blob))).toContain('solo tiene la fila de títulos')
  })

  it('plantilla CSV: UTF-8 con BOM y solo la fila de títulos', () => {
    expect(csvTemplate()).toBe('\uFEFFNombre,Apellidos,Empresa,Correo,Teléfono,Origen,Notas\r\n')
  })

  it('un archivo que no es Excel: mensaje claro', async () => {
    expect(await fileError(readXlsx(new Blob(['no es un zip'])))).toBe(XLSX_READ_ERROR)
  })

  it('tipo de archivo por extensión', () => {
    expect(importFileKind('Clientes.CSV')).toBe('csv')
    expect(importFileKind('clientes.xlsx')).toBe('xlsx')
    expect(() => importFileKind('clientes.xls')).toThrow('versión antigua de Excel')
    expect(() => importFileKind('clientes.pdf')).toThrow('Sube un archivo de Excel (.xlsx) o CSV')
  })
})

describe('bitácora', () => {
  const entry = (changes: Record<string, unknown>): AuditEntry => ({
    id: 1,
    action: 'contacts_import',
    table_name: 'contacts',
    record_id: '00000000-0000-4000-8000-000000000000',
    actor_id: null,
    actor_label: 'Olga',
    subject_label: null,
    changes: changes as AuditEntry['changes'],
    created_at: '2026-11-19T10:00:00Z',
  })

  it('importación de contactos con conteos', () => {
    expect(
      describeAuditEntry(entry({ total_rows: 6, imported: 2, duplicates: 2, invalid: 2 })),
    ).toBe('Importó 2 contactos (2 omitidos por duplicado, 2 con errores)')
    expect(
      describeAuditEntry(entry({ total_rows: 1, imported: 1, duplicates: 0, invalid: 0 })),
    ).toBe('Importó 1 contacto')
    expect(
      describeAuditEntry(entry({ total_rows: 3, imported: 0, duplicates: 1, invalid: 2 })),
    ).toBe('Importó 0 contactos (1 omitido por duplicado, 2 con errores)')
  })
})
