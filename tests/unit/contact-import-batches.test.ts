import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  importErrorMessage,
  importInBatches,
  reviewImport,
  stopsImport,
} from '@/features/contacts/import/api'
import {
  batchProgressText,
  batchRequestId,
  failedRangeText,
  findFileDuplicates,
  importBatches,
  IMPORT_BATCH_SIZE,
  mergeOutcomes,
  mergeReview,
  pendingBatches,
  replayedRangeText,
  splitIntoBatches,
  type BatchedImport,
  type ImportBatch,
} from '@/features/contacts/import/batches'
import { autoMapColumns } from '@/features/contacts/import/columns'
import { parseCsvText } from '@/features/contacts/import/csv'
import { errorRowsCsv } from '@/features/contacts/import/errors-export'
import { prepareImport, type ImportRowPayload } from '@/features/contacts/import/normalize'
import { describeRowResult, type ImportResult } from '@/features/contacts/import/result'

// Importación por partes (src/features/contacts/import/batches.ts y api.ts). La base se simula: aquí se prueba
// cómo se parte el archivo, los duplicados entre partes, el identificador de cada parte y cómo se juntan los
// resultados; tests/integration/db/contact-import.test.ts lo prueba contra Supabase local.

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }))

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '22222222-2222-4222-8222-222222222222'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** `count` filas válidas y distintas, con los números de fila de la hoja (títulos en la fila 1). */
function rows(count: number, firstRow = 2): ImportRowPayload[] {
  return Array.from({ length: count }, (_, index) => ({
    row: firstRow + index,
    first_name: `Persona ${index}`,
    email: `persona.${index}@example.com`,
  }))
}

const PLAN = { max_contacts: 500, active_contacts: 5, new_contacts: 0, exceeds: false }

/** Lo que respondería la base si todas las filas de la parte estuvieran bien. */
/** Lo que respondería la base: las filas marcadas con duplicate_of_row cuentan como duplicadas del archivo. */
function okResult(
  batch: ImportBatch,
  { dryRun, replayed = false }: { dryRun: boolean; replayed?: boolean },
): ImportResult {
  const duplicates = batch.rows.filter((row) => row.duplicate_of_row !== undefined).length
  const count = batch.rows.length - duplicates
  return {
    import_id: dryRun ? null : '00000000-0000-4000-8000-000000000000',
    dry_run: dryRun,
    replayed,
    total_rows: batch.rows.length,
    imported: dryRun ? 0 : count,
    ready: dryRun ? count : 0,
    duplicates,
    invalid: 0,
    plan: { ...PLAN, new_contacts: count, exceeds: PLAN.active_contacts + count > 500 },
    rows: batch.rows.map((row) =>
      row.duplicate_of_row !== undefined
        ? {
            row: row.row,
            status: 'duplicate_file',
            of_row: row.duplicate_of_row,
            ...(row.duplicate_field ? { field: row.duplicate_field } : {}),
          }
        : { row: row.row, status: dryRun ? 'ready' : 'imported' },
    ),
  }
}

const NETWORK_ERROR = { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' }
const NETWORK_TEXT = 'No pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo.'
const PLAN_ERROR = {
  code: 'P0001',
  message:
    'Tu plan permite hasta 500 contactos. Tienes 450 y el archivo trae 200 nuevos: puedes importar 50 como máximo.',
}

describe('partes de 200 filas', () => {
  it('450 filas → 200, 200 y 50, con su número de fila', () => {
    const parts = splitIntoBatches(rows(450))
    expect(IMPORT_BATCH_SIZE).toBe(200)
    expect(parts.total).toBe(450)
    expect(parts.batches.map((batch) => batch.rows.length)).toEqual([200, 200, 50])
    expect(parts.batches.map((batch) => [batch.firstRow, batch.lastRow])).toEqual([
      [2, 201],
      [202, 401],
      [402, 451],
    ])
    expect(parts.batches[1]?.rows[0]).toEqual({
      row: 202,
      first_name: 'Persona 200',
      email: 'persona.200@example.com',
    })
    expect(parts.batches[2]?.positions).toEqual(Array.from({ length: 50 }, (_, i) => 400 + i))
  })

  it('1,000 filas → 5 partes; 200 filas exactas → 1 parte', () => {
    expect(splitIntoBatches(rows(1000)).batches).toHaveLength(5)
    expect(splitIntoBatches(rows(200)).batches).toHaveLength(1)
    expect(splitIntoBatches(rows(201)).batches.map((batch) => batch.rows.length)).toEqual([200, 1])
  })

  it('conserva los números de fila aunque el archivo tenga filas vacías en medio', async () => {
    const table = await parseCsvText('Nombre\nAna\n\nBeto\nCarla\n\n\nDani\n')
    const { payload } = prepareImport(table, autoMapColumns(table.headers))
    const parts = splitIntoBatches(payload, 2)
    expect(parts.batches.map((batch) => batch.rows.map((row) => row.row))).toEqual([
      [2, 4],
      [5, 8],
    ])
    expect(parts.batches.map((batch) => [batch.firstRow, batch.lastRow])).toEqual([
      [2, 4],
      [5, 8],
    ])
  })
})

describe('duplicados en todo el archivo (antes de partirlo)', () => {
  it('mismo correo sin importar mayúsculas ni espacios: gana la primera fila', () => {
    const duplicates = findFileDuplicates([
      { row: 2, first_name: 'Ana', email: 'Ana@Example.com' },
      { row: 3, first_name: 'Beto', email: 'beto@example.com' },
      { row: 4, first_name: 'Ana bis', email: ' ana@example.com ' },
      { row: 5, first_name: 'Ana tris', email: 'ANA@EXAMPLE.COM' },
    ])
    expect([...duplicates]).toEqual([
      [2, { row: 4, status: 'duplicate_file', field: 'email', of_row: 2 }],
      [3, { row: 5, status: 'duplicate_file', field: 'email', of_row: 2 }],
    ])
  })

  it('mismo teléfono escrito de distintas formas (E.164 y celular viejo con "1")', async () => {
    const table = await parseCsvText(
      [
        'Nombre,Teléfono',
        'Ana,55 1111 0091',
        'Beto,+52 1 55 1111 0091',
        'Carla,044 55 1111 0091',
        'Dani,5215511110091',
        'Eva,55 1111 0092',
      ].join('\n'),
    )
    const { payload } = prepareImport(table, autoMapColumns(table.headers))
    const duplicates = findFileDuplicates(payload)
    expect([...duplicates.values()]).toEqual([
      { row: 3, status: 'duplicate_file', field: 'phone', of_row: 2 },
      { row: 4, status: 'duplicate_file', field: 'phone', of_row: 2 },
      { row: 5, status: 'duplicate_file', field: 'phone', of_row: 2 },
    ])
    // La misma regla que la base aunque el teléfono llegue con espacios y el "1" viejo.
    expect([
      ...findFileDuplicates([
        { row: 2, first_name: 'Ana', phone: '+525511110091' },
        { row: 3, first_name: 'Beto', phone: '+52 1 (55) 1111-0091' },
      ]).values(),
    ]).toEqual([{ row: 3, status: 'duplicate_file', field: 'phone', of_row: 2 }])
  })

  it('el correo se revisa antes que el teléfono', () => {
    const duplicates = findFileDuplicates([
      { row: 2, first_name: 'Ana', phone: '+525511110091' },
      { row: 3, first_name: 'Beto', email: 'beto@example.com' },
      { row: 4, first_name: 'Beto bis', email: 'beto@example.com', phone: '+525511110091' },
    ])
    expect(duplicates.get(2)).toEqual({
      row: 4,
      status: 'duplicate_file',
      field: 'email',
      of_row: 3,
    })
  })

  it('una fila con errores no cuenta como "la primera"', () => {
    const duplicates = findFileDuplicates([
      { row: 2, email: 'sin.nombre@example.com' }, // sin nombre
      { row: 3, first_name: 'Ana', email: 'ana@example.com', phone: '5511' }, // teléfono no válido
      { row: 4, first_name: 'Beto', email: 'ana@example.com', source: 'Facebook' }, // origen no válido
      { row: 5, first_name: 'X'.repeat(101), email: 'ana@example.com' }, // nombre demasiado largo
      { row: 6, first_name: 'Carla', email: 'correo-invalido' }, // correo no válido
      { row: 7, first_name: 'Ana', email: 'sin.nombre@example.com' }, // primera válida
      { row: 8, first_name: 'Ana', email: 'ana@example.com', source: 'referral' }, // primera válida
      { row: 9, first_name: 'Ana bis', email: 'ana@example.com' }, // duplicada de la 8
      { row: 10, first_name: 'Dani', notes: 'n'.repeat(5001), email: 'dani@example.com' }, // notas largas
      { row: 11, first_name: 'Dani', email: 'dani@example.com' }, // primera válida
    ])
    expect([...duplicates.values()]).toEqual([
      { row: 9, status: 'duplicate_file', field: 'email', of_row: 8 },
    ])
  })

  it('las duplicadas (también las de otra parte) se mandan sin datos, marcadas, para que la base las cuente', () => {
    const payload: ImportRowPayload[] = [
      { row: 2, first_name: 'Ana', email: 'ana@example.com' },
      { row: 3, first_name: 'Beto', phone: '+525511110092' },
      { row: 4, first_name: 'Carla', email: 'carla@example.com' },
      { row: 5, first_name: 'Ana bis', email: 'ANA@example.com' }, // parte 2, igual a la fila 2
      { row: 6, first_name: 'Beto bis', phone: '+525511110092' }, // parte 3, igual a la fila 3
      { row: 7, first_name: 'Ana tris', email: 'ana@example.com' }, // parte 3, igual a la fila 2
    ]
    const parts = splitIntoBatches(payload, 2)
    expect(parts.batches.map((batch) => batch.positions)).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ])
    expect(parts.batches.flatMap((batch) => batch.rows).slice(3)).toEqual([
      { row: 5, duplicate_of_row: 2, duplicate_field: 'email' },
      { row: 6, duplicate_of_row: 3, duplicate_field: 'phone' },
      { row: 7, duplicate_of_row: 2, duplicate_field: 'email' },
    ])
    expect([...parts.fileDuplicates.keys()]).toEqual([3, 4, 5])
  })
})

describe('identificador de cada parte', () => {
  it('el mismo contenido da el mismo UUID; otro negocio u otras filas, uno distinto', async () => {
    const batch = rows(200)
    const id = await batchRequestId(ORG, batch)
    expect(id).toMatch(UUID)
    expect(await batchRequestId(ORG, rows(200))).toBe(id)
    expect(await batchRequestId(OTHER_ORG, batch)).not.toBe(id)
    expect(await batchRequestId(ORG, rows(199))).not.toBe(id)
    expect(
      await batchRequestId(ORG, [{ ...batch[0], first_name: 'Otra' } as ImportRowPayload]),
    ).not.toBe(await batchRequestId(ORG, batch.slice(0, 1)))
    expect(await batchRequestId(ORG, rows(200, 3))).not.toBe(id)
  })

  it('formato UUID válido (versión 8, variante estándar) para muchas entradas', async () => {
    const ids = await Promise.all(
      Array.from({ length: 50 }, (_, index) => batchRequestId(ORG, rows(1, index + 2))),
    )
    for (const id of ids) expect(id).toMatch(UUID)
    expect(new Set(ids).size).toBe(50)
  })
})

describe('revisión por partes', () => {
  it('junta las filas en el orden del archivo, suma los conteos y calcula el plan', () => {
    const payload: ImportRowPayload[] = [
      ...rows(3),
      { row: 5, first_name: 'Ana bis', email: 'persona.0@example.com' }, // duplicada de la fila 2
      { row: 6, first_name: 'Eva', email: 'correo-malo' },
    ]
    const parts = splitIntoBatches(payload, 2)
    expect(parts.batches.map((batch) => batch.rows.map((row) => row.row))).toEqual([
      [2, 3],
      [4, 5],
      [6],
    ])
    const [first, second, third] = parts.batches.map((batch) => okResult(batch, { dryRun: true }))
    const invalid: ImportResult = {
      ...(third as ImportResult),
      ready: 0,
      invalid: 1,
      plan: { max_contacts: 500, active_contacts: 5, new_contacts: 0, exceeds: false },
      rows: [{ row: 6, status: 'invalid', field: 'email', code: 'invalid' }],
    }
    const review = mergeReview(parts, [first, second, invalid] as ImportResult[])
    expect(review.rows).toEqual([
      { row: 2, status: 'ready' },
      { row: 3, status: 'ready' },
      { row: 4, status: 'ready' },
      { row: 5, status: 'duplicate_file', field: 'email', of_row: 2 },
      { row: 6, status: 'invalid', field: 'email', code: 'invalid' },
    ])
    expect(review).toMatchObject({ ready: 3, duplicates: 1, invalid: 1, notImported: 0 })
    expect(review.plan).toEqual({
      max_contacts: 500,
      active_contacts: 5,
      new_contacts: 3,
      exceeds: false,
    })
  })

  it('el plan se calcula con todas las partes (cada una sola cabría)', () => {
    const parts = splitIntoBatches(rows(600))
    const results = parts.batches.map((batch) => okResult(batch, { dryRun: true }))
    expect(results.every((result) => !result.plan.exceeds)).toBe(true)
    const review = mergeReview(parts, results)
    expect(review.plan).toEqual({
      max_contacts: 500,
      active_contacts: 5,
      new_contacts: 600,
      exceeds: true,
    })
    const unlimited = mergeReview(
      parts,
      results.map((result) => ({ ...result, plan: { ...result.plan, max_contacts: null } })),
    )
    expect(unlimited.plan.exceeds).toBe(false)
  })

  it('con la base simulada: una llamada por parte, todas como revisión y sin request_id', async () => {
    rpc.mockReset()
    rpc.mockImplementation((_name: string, args: { p_rows: ImportRowPayload[] }) =>
      Promise.resolve({
        data: okResult(
          { firstRow: 0, lastRow: 0, rows: args.p_rows, positions: [] },
          { dryRun: true },
        ),
        error: null,
      }),
    )
    const progress: string[] = []
    const review = await reviewImport({
      organizationId: ORG,
      parts: splitIntoBatches(rows(450)),
      onProgress: (step) => progress.push(batchProgressText('Revisando', step)),
    })
    expect(rpc).toHaveBeenCalledTimes(3)
    for (const [name, args] of rpc.mock.calls as [string, Record<string, unknown>][]) {
      expect(name).toBe('import_contacts')
      expect(args).toMatchObject({
        p_organization_id: ORG,
        p_dry_run: true,
        p_request_id: undefined,
      })
    }
    expect(review.ready).toBe(450)
    expect(progress).toEqual([
      'Revisando… lote 1 de 3',
      'Revisando… lote 2 de 3',
      'Revisando… lote 3 de 3',
    ])
  })

  it('si una parte de la revisión falla, la revisión entera falla con un mensaje claro', async () => {
    rpc.mockReset()
    rpc.mockResolvedValueOnce({
      data: okResult(splitIntoBatches(rows(450)).batches[0] as ImportBatch, { dryRun: true }),
      error: null,
    })
    rpc.mockResolvedValueOnce({ data: null, error: NETWORK_ERROR })
    const error = await reviewImport({
      organizationId: ORG,
      parts: splitIntoBatches(rows(450)),
    }).catch((caught: unknown) => caught)
    expect(importErrorMessage(error)).toBe(NETWORK_TEXT)
    expect(rpc).toHaveBeenCalledTimes(2)
  })
})

describe('importación real por partes', () => {
  let parts: BatchedImport
  beforeEach(() => {
    parts = splitIntoBatches(rows(450))
    rpc.mockReset()
  })

  /** La base simulada: falla en las llamadas indicadas (1 = la primera). */
  function fakeDatabase(failures: Record<number, unknown> = {}) {
    let call = 0
    rpc.mockImplementation(
      (_name: string, args: { p_rows: ImportRowPayload[]; p_dry_run: boolean }) => {
        call += 1
        const failure = failures[call]
        if (failure) return Promise.resolve({ data: null, error: failure })
        const batch = { firstRow: 0, lastRow: 0, rows: args.p_rows, positions: [] }
        return Promise.resolve({ data: okResult(batch, { dryRun: args.p_dry_run }), error: null })
      },
    )
  }
  const sentRows = () =>
    (rpc.mock.calls as [string, { p_rows: ImportRowPayload[] }][]).map(([, args]) =>
      args.p_rows.map((row) => row.row),
    )
  const sentIds = () =>
    (rpc.mock.calls as [string, { p_request_id: string }][]).map(([, args]) => args.p_request_id)

  it('cada parte con el request_id que sale de su contenido', async () => {
    fakeDatabase()
    const outcomes = await importInBatches({ organizationId: ORG, parts })
    expect(outcomes.map((outcome) => outcome.status)).toEqual(['done', 'done', 'done'])
    const expected = await Promise.all(
      parts.batches.map((batch) => batchRequestId(ORG, batch.rows)),
    )
    expect(sentIds()).toEqual(expected)
    expect(new Set(expected).size).toBe(3)
    const summary = mergeOutcomes(parts, outcomes)
    expect(summary).toMatchObject({
      imported: 450,
      notImported: 0,
      failed: [],
      replayed: [],
      allReplayed: false,
    })
  })

  it('una parte falla: se sigue con las demás, se dice qué filas faltan y el reintento solo manda esa', async () => {
    fakeDatabase({ 2: NETWORK_ERROR })
    const progress: string[] = []
    const outcomes = await importInBatches({
      organizationId: ORG,
      parts,
      onProgress: (step) => progress.push(batchProgressText('Importando', step)),
    })
    expect(outcomes.map((outcome) => outcome.status)).toEqual(['done', 'failed', 'done'])
    expect(progress).toEqual([
      'Importando… lote 1 de 3',
      'Importando… lote 2 de 3',
      'Importando… lote 3 de 3',
    ])
    const summary = mergeOutcomes(parts, outcomes)
    expect(summary).toMatchObject({ imported: 250, notImported: 200, anyDone: true })
    expect(summary.failed).toEqual([{ firstRow: 202, lastRow: 401, reason: NETWORK_TEXT }])
    expect(summary.failed.map(failedRangeText)).toEqual([
      'No se importaron las filas 202 a 401: no pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo.',
    ])
    // Las filas de la parte que falló: en la tabla y en la descarga, con el motivo.
    expect(summary.rows[199]).toEqual({ row: 201, status: 'imported' })
    expect(summary.rows[200]).toEqual({ row: 202, status: 'not_imported', reason: NETWORK_TEXT })
    expect(summary.rows[399]).toEqual({ row: 401, status: 'not_imported', reason: NETWORK_TEXT })
    expect(summary.rows[400]).toEqual({ row: 402, status: 'imported' })
    expect(describeRowResult(summary.rows[200] ?? { row: 0, status: 'ready' })).toBe(
      'No se importó: no pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo.',
    )
    expect(pendingBatches(outcomes)).toEqual([1])

    const firstIds = sentIds()
    rpc.mockClear()
    const retried = await importInBatches({ organizationId: ORG, parts, previous: outcomes })
    expect(sentRows()).toEqual([parts.batches[1]?.rows.map((row) => row.row)])
    expect(sentIds()).toEqual([firstIds[1]])
    const after = mergeOutcomes(parts, retried)
    expect(after).toMatchObject({ imported: 450, notImported: 0, failed: [] })
    expect(pendingBatches(retried)).toEqual([])
  })

  it('la descarga de filas con error incluye las que no se importaron, con el motivo', async () => {
    const csv = ['Nombre,Correo', ...rows(450).map((row) => `${row.first_name},${row.email}`)].join(
      '\n',
    )
    const table = await parseCsvText(csv)
    const prepared = prepareImport(table, autoMapColumns(table.headers))
    const fromFile = splitIntoBatches(prepared.payload)
    fakeDatabase({ 2: NETWORK_ERROR })
    const outcomes = await importInBatches({ organizationId: ORG, parts: fromFile })
    const lines = errorRowsCsv(table, mergeOutcomes(fromFile, outcomes), prepared.hints)
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n')
    expect(lines).toHaveLength(201)
    expect(lines[0]).toBe('Nombre,Correo,Motivo')
    expect(lines[1]).toBe(
      'Persona 200,persona.200@example.com,No se importó: no pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo.',
    )
  })

  it('límite del plan: se deja de mandar y las partes siguientes quedan como no enviadas', async () => {
    parts = splitIntoBatches(rows(1000))
    fakeDatabase({ 2: PLAN_ERROR })
    const outcomes = await importInBatches({ organizationId: ORG, parts })
    expect(outcomes.map((outcome) => outcome.status)).toEqual([
      'done',
      'failed',
      'not_sent',
      'not_sent',
      'not_sent',
    ])
    expect(rpc).toHaveBeenCalledTimes(2)
    const summary = mergeOutcomes(parts, outcomes)
    // Las partes seguidas con el mismo motivo se dicen juntas.
    expect(summary.failed).toEqual([{ firstRow: 202, lastRow: 1001, reason: PLAN_ERROR.message }])
    expect(summary.notImported).toBe(800)
    expect(pendingBatches(outcomes)).toEqual([1, 2, 3, 4])
  })

  it('partes que fallan por separado se dicen por separado; sin conexión no detiene las demás', async () => {
    parts = splitIntoBatches(rows(1000))
    fakeDatabase({ 2: NETWORK_ERROR, 4: NETWORK_ERROR })
    const outcomes = await importInBatches({ organizationId: ORG, parts })
    expect(rpc).toHaveBeenCalledTimes(5)
    expect(
      mergeOutcomes(parts, outcomes).failed.map((range) => [range.firstRow, range.lastRow]),
    ).toEqual([
      [202, 401],
      [602, 801],
    ])
  })

  it('qué errores detienen la importación', () => {
    expect(stopsImport(PLAN_ERROR)).toBe(true)
    expect(stopsImport({ code: '42501', message: 'Debes iniciar sesión.' })).toBe(true)
    expect(stopsImport({ code: 'PGRST301', message: 'JWT expired' })).toBe(true)
    expect(stopsImport(NETWORK_ERROR)).toBe(false)
    expect(
      stopsImport({ code: '57014', message: 'canceling statement due to statement timeout' }),
    ).toBe(false)
    expect(stopsImport(new Error('x'))).toBe(false)
  })

  it('una respuesta con menos filas de las que se mandaron cuenta como parte fallida', async () => {
    const outcomes = await importBatches({
      parts,
      send: (batch) =>
        Promise.resolve({
          ...okResult(batch, { dryRun: false }),
          rows: [] as ImportResult['rows'],
        }),
      describeError: importErrorMessage,
      stops: stopsImport,
    })
    expect(outcomes).toEqual([
      { status: 'failed', reason: 'Ocurrió un error inesperado. Intenta de nuevo.' },
      { status: 'failed', reason: 'Ocurrió un error inesperado. Intenta de nuevo.' },
      { status: 'failed', reason: 'Ocurrió un error inesperado. Intenta de nuevo.' },
    ])
    expect(mergeOutcomes(parts, outcomes)).toMatchObject({ anyDone: false, notImported: 450 })
  })

  it('una parte que ya se había importado (replayed) se dice; si todas lo estaban, también', () => {
    const outcomes = parts.batches.map((batch, index) => ({
      status: 'done' as const,
      result: okResult(batch, { dryRun: false, replayed: index !== 0 }),
    }))
    const summary = mergeOutcomes(parts, outcomes)
    expect(summary.replayed).toEqual([{ firstRow: 202, lastRow: 451 }])
    expect(summary.allReplayed).toBe(false)
    expect(summary.replayed.map(replayedRangeText)).toEqual([
      'Las filas 202 a 451: esta parte ya se había importado antes; no se repitió.',
    ])
    // Los estados salen del resultado guardado.
    expect(summary.rows[300]).toEqual({ row: 302, status: 'imported' })
    expect(summary.imported).toBe(450)

    const all = mergeOutcomes(
      parts,
      parts.batches.map((batch) => ({
        status: 'done' as const,
        result: okResult(batch, { dryRun: false, replayed: true }),
      })),
    )
    expect(all.allReplayed).toBe(true)
  })

  it('texto del avance: con una sola parte, sin número de lote', () => {
    expect(batchProgressText('Importando', null)).toBe('Importando…')
    expect(batchProgressText('Importando', { current: 1, total: 1 })).toBe('Importando…')
    expect(batchProgressText('Importando', { current: 2, total: 5 })).toBe(
      'Importando… lote 2 de 5',
    )
    expect(
      failedRangeText({
        firstRow: 7,
        lastRow: 7,
        reason: 'Tu sesión terminó. Inicia sesión de nuevo.',
      }),
    ).toBe('No se importó la fila 7: tu sesión terminó. Inicia sesión de nuevo.')
  })
})
