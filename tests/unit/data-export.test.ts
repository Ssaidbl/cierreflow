import { readSheet } from 'read-excel-file/node'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  EXPORT_FORBIDDEN_MESSAGE,
  exportData,
  exportFailureMessage,
  fetchAllInBatches,
  type ActivityExportRow,
  type ContactExportRow,
  type LeadExportRow,
  type TaskExportRow,
} from '@/features/data-export/api'
import { describeExportCounts, exportProgressText } from '@/features/data-export/catalogs'
import {
  buildXlsx,
  exportFileName,
  exportSlug,
  MONEY_FORMAT,
  tableToCsv,
  xlsxSheets,
} from '@/features/data-export/files'
import {
  buildExportTable,
  buildExportTables,
  exportMoney,
  formatExportDateTime,
} from '@/features/data-export/rows'

// Exportar datos (src/features/data-export): etiquetas, fechas en la zona del negocio, montos, nombres de archivo,
// CSV/Excel y el ciclo de lotes. La base se simula; tests/integration/db/data-export.test.ts lo prueba contra
// Supabase local y tests/e2e/data-export.spec.ts en el navegador.

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }))

const CDMX = 'America/Mexico_City'
const TIJUANA = 'America/Tijuana'

const contact: ContactExportRow = {
  id: '00000000-0000-4000-8000-000000000001',
  first_name: 'Lucía',
  last_name: 'Demo Hernández',
  email: 'lucia.demo@example.com',
  phone: '+525511110001',
  company_name: 'Transportes Demo',
  job_title: 'Gerente de flota',
  source: 'referral',
  owner_name: 'Olga Demo',
  notes: 'Contacto de prueba.',
  created_at: '2026-11-19T16:30:00Z',
  updated_at: '2026-11-20T03:05:00+00:00',
}

const lead: LeadExportRow = {
  id: '00000000-0000-4000-8000-000000000002',
  title: 'Mantenimiento de flotilla (demo)',
  contact_name: 'Lucía Demo Hernández',
  contact_phone: '+525511110001',
  stage_name: 'Ganado',
  status: 'won',
  value: 12500,
  next_follow_up_at: null,
  closed_at: '2026-11-18T18:00:00Z',
  lost_reason: null,
  owner_name: null,
  created_at: '2026-11-01T15:00:00Z',
  updated_at: '2026-11-18T18:00:00Z',
}

const task: TaskExportRow = {
  id: '00000000-0000-4000-8000-000000000003',
  title: 'Llamar a Lucía',
  description: null,
  status: 'pending',
  priority: 'high',
  due_at: '2026-11-21T00:00:00Z',
  completed_at: null,
  contact_name: null,
  lead_title: 'Mantenimiento de flotilla (demo)',
  assignees: 'Adán Demo, Mara Demo',
  created_by_name: 'Olga Demo',
  created_at: '2026-11-19T16:30:00Z',
}

const activity: ActivityExportRow = {
  id: '00000000-0000-4000-8000-000000000004',
  type: 'stage_change',
  occurred_at: '2026-11-19T16:30:00Z',
  body: null,
  contact_name: 'Lucía Demo Hernández',
  lead_title: 'Mantenimiento de flotilla (demo)',
  author_name: 'Adán Demo',
  created_at: '2026-11-19T16:30:00Z',
}

describe('fechas y montos', () => {
  it('fecha y hora de 24 h en la zona del negocio, vacía si no hay', () => {
    expect(formatExportDateTime('2026-11-19T16:30:00Z', CDMX)).toBe('19/11/2026 10:30')
    expect(formatExportDateTime('2026-11-19T16:30:00Z', TIJUANA)).toBe('19/11/2026 08:30')
    // Las 21:05 del 19 en la Ciudad de México ya son el 20 en UTC.
    expect(formatExportDateTime('2026-11-20T03:05:00+00:00', CDMX)).toBe('19/11/2026 21:05')
    expect(formatExportDateTime('2026-01-05T06:00:00Z', CDMX)).toBe('05/01/2026 00:00')
    expect(formatExportDateTime(null, CDMX)).toBe('')
    expect(formatExportDateTime('', CDMX)).toBe('')
    expect(formatExportDateTime('no es fecha', CDMX)).toBe('')
  })

  it('monto: número (también si llega como texto) o vacío', () => {
    expect(exportMoney(12500)).toBe(12500)
    expect(exportMoney('3500.50')).toBe(3500.5)
    expect(exportMoney(0)).toBe(0)
    expect(exportMoney(null)).toBeNull()
    expect(exportMoney('abc')).toBeNull()
  })
})

describe('tablas con títulos en español y valores legibles', () => {
  it('contactos: origen con su etiqueta y teléfono legible', () => {
    const table = buildExportTable('contacts', [contact], CDMX)
    expect(table.title).toBe('Contactos')
    expect(table.columns.map((column) => column.header)).toEqual([
      'Nombre',
      'Apellidos',
      'Correo',
      'Teléfono',
      'Empresa',
      'Puesto',
      'Origen',
      'Responsable',
      'Notas',
      'Creado',
      'Actualizado',
    ])
    expect(table.rows).toEqual([
      [
        'Lucía',
        'Demo Hernández',
        'lucia.demo@example.com',
        '+52 55 1111 0001',
        'Transportes Demo',
        'Gerente de flota',
        'Recomendación',
        'Olga Demo',
        'Contacto de prueba.',
        '19/11/2026 10:30',
        '19/11/2026 21:05',
      ],
    ])
    // Vacíos y un origen que el catálogo no conoce (se deja tal cual).
    const bare = buildExportTable(
      'contacts',
      [
        {
          ...contact,
          last_name: null,
          email: null,
          phone: null,
          company_name: null,
          job_title: null,
          source: 'tiktok',
          owner_name: null,
          notes: null,
        },
      ],
      CDMX,
    )
    expect(bare.rows[0]?.slice(0, 9)).toEqual(['Lucía', '', '', '', '', '', 'tiktok', '', ''])
    expect(buildExportTable('contacts', [{ ...contact, source: null }], CDMX).rows[0]?.[6]).toBe('')
  })

  it('oportunidades: estado en palabras y valor como número', () => {
    const table = buildExportTable(
      'leads',
      [lead, { ...lead, status: 'lost', value: '99.9' }],
      CDMX,
    )
    expect(table.title).toBe('Oportunidades')
    expect(table.columns.map((column) => column.header)).toEqual([
      'Oportunidad',
      'Cliente',
      'Teléfono del cliente',
      'Etapa',
      'Estado',
      'Valor (MXN)',
      'Próximo seguimiento',
      'Cerrada el',
      'Motivo de pérdida',
      'Responsable',
      'Creada',
      'Actualizada',
    ])
    expect(table.columns.filter((column) => column.money).map((column) => column.header)).toEqual([
      'Valor (MXN)',
    ])
    expect(table.rows[0]).toEqual([
      'Mantenimiento de flotilla (demo)',
      'Lucía Demo Hernández',
      '+52 55 1111 0001',
      'Ganado',
      'Ganada',
      12500,
      '',
      '18/11/2026 12:00',
      '',
      '',
      '01/11/2026 09:00',
      '18/11/2026 12:00',
    ])
    expect(table.rows[1]?.[4]).toBe('Perdida')
    expect(table.rows[1]?.[5]).toBe(99.9)
    expect(buildExportTable('leads', [{ ...lead, status: 'open' }], CDMX).rows[0]?.[4]).toBe(
      'Abierta',
    )
  })

  it('tareas: estado y prioridad con las etiquetas de la app', () => {
    const table = buildExportTable(
      'tasks',
      [task, { ...task, status: 'done', priority: 'low', completed_at: '2026-11-19T17:00:00Z' }],
      CDMX,
    )
    expect(table.columns.map((column) => column.header)).toEqual([
      'Tarea',
      'Descripción',
      'Estado',
      'Prioridad',
      'Vence',
      'Completada el',
      'Cliente',
      'Oportunidad',
      'Responsables',
      'Creada por',
      'Creada',
    ])
    expect(table.rows[0]).toEqual([
      'Llamar a Lucía',
      '',
      'Pendiente',
      'Alta',
      '20/11/2026 18:00',
      '',
      '',
      'Mantenimiento de flotilla (demo)',
      'Adán Demo, Mara Demo',
      'Olga Demo',
      '19/11/2026 10:30',
    ])
    expect(table.rows[1]?.slice(2, 6)).toEqual([
      'Completada',
      'Baja',
      '20/11/2026 18:00',
      '19/11/2026 11:00',
    ])
    expect(
      buildExportTable(
        'tasks',
        [{ ...task, status: 'cancelled', priority: 'normal' }],
        CDMX,
      ).rows[0]?.slice(2, 4),
    ).toEqual(['Cancelada', 'Normal'])
  })

  it('actividades: tipos de la app y "Cambio de etapa"', () => {
    const types = ['note', 'call', 'email', 'meeting', 'whatsapp', 'visit', 'stage_change']
    const table = buildExportTable(
      'activities',
      types.map((type) => ({ ...activity, type })),
      CDMX,
    )
    expect(table.columns.map((column) => column.header)).toEqual([
      'Tipo',
      'Fecha',
      'Descripción',
      'Cliente',
      'Oportunidad',
      'Registrada por',
      'Registrada el',
    ])
    expect(table.rows.map((row) => row[0])).toEqual([
      'Nota',
      'Llamada',
      'Correo',
      'Reunión',
      'WhatsApp',
      'Visita',
      'Cambio de etapa',
    ])
    expect(table.rows[0]).toEqual([
      'Nota',
      '19/11/2026 10:30',
      '',
      'Lucía Demo Hernández',
      'Mantenimiento de flotilla (demo)',
      'Adán Demo',
      '19/11/2026 10:30',
    ])
  })

  it('las hojas van siempre en el mismo orden', () => {
    const tables = buildExportTables(
      { activities: [activity], contacts: [contact], tasks: [], leads: [lead] },
      CDMX,
    )
    expect(tables.map((table) => table.title)).toEqual([
      'Contactos',
      'Oportunidades',
      'Tareas',
      'Actividades',
    ])
    expect(tables.map((table) => table.rows.length)).toEqual([1, 1, 0, 1])
    expect(buildExportTables({ tasks: [task] }, CDMX).map((table) => table.entity)).toEqual([
      'tasks',
    ])
  })
})

describe('nombres de archivo', () => {
  it('slug ASCII en minúsculas con guiones', () => {
    expect(exportSlug('Taller Mecánico Díaz & Hijos')).toBe('taller-mecanico-diaz-hijos')
    expect(exportSlug('  Ñandú  S.A. de C.V. ')).toBe('nandu-s-a-de-c-v')
    expect(exportSlug('¡¡¡!!!')).toBe('negocio')
    expect(exportSlug('')).toBe('negocio')
    const long = exportSlug(`${'a'.repeat(59)} bcd`)
    expect(long).toBe('a'.repeat(59))
    expect(long.length).toBeLessThanOrEqual(60)
  })

  it('Excel y CSV con la fecha del día en la zona del negocio', () => {
    // 03:05 UTC del 20 = 21:05 del 19 en la Ciudad de México.
    const now = new Date('2026-11-20T03:05:00Z')
    expect(
      exportFileName({ businessName: 'Taller Demo A', format: 'xlsx', now, timeZone: CDMX }),
    ).toBe('cierreflow-taller-demo-a-2026-11-19.xlsx')
    expect(
      exportFileName({
        businessName: 'Taller Demo A',
        format: 'csv',
        entity: 'contacts',
        now,
        timeZone: CDMX,
      }),
    ).toBe('cierreflow-taller-demo-a-contactos-2026-11-19.csv')
    expect(
      ['leads', 'tasks', 'activities'].map((entity) =>
        exportFileName({
          businessName: 'Taller Demo A',
          format: 'csv',
          entity: entity as 'leads' | 'tasks' | 'activities',
          now,
          timeZone: 'UTC',
        }),
      ),
    ).toEqual([
      'cierreflow-taller-demo-a-oportunidades-2026-11-20.csv',
      'cierreflow-taller-demo-a-tareas-2026-11-20.csv',
      'cierreflow-taller-demo-a-actividades-2026-11-20.csv',
    ])
  })
})

describe('CSV', () => {
  it('BOM, títulos, montos sin separador de miles y protección contra fórmulas', () => {
    const table = buildExportTable(
      'leads',
      [
        { ...lead, title: '=HYPERLINK("http://x","clic")', value: 12500, contact_phone: null },
        { ...lead, title: 'Normal, con coma', value: 0.5, owner_name: '@alguien' },
      ],
      CDMX,
    )
    const csv = tableToCsv(table)
    expect(csv.startsWith('\uFEFFOportunidad,Cliente,Teléfono del cliente,Etapa,Estado,')).toBe(
      true,
    )
    const lines = csv.split('\r\n')
    expect(lines).toHaveLength(4) // títulos, 2 filas y la línea vacía final
    expect(lines[1]).toBe(
      `"'=HYPERLINK(""http://x"",""clic"")",Lucía Demo Hernández,,Ganado,Ganada,12500.00,,18/11/2026 12:00,,,01/11/2026 09:00,18/11/2026 12:00`,
    )
    expect(lines[2]).toContain('"Normal, con coma"')
    expect(lines[2]).toContain(',0.50,')
    expect(lines[2]).toContain(",'@alguien,")
  })

  it('un teléfono legible empieza con + y también se protege', () => {
    const csv = tableToCsv(buildExportTable('contacts', [contact], CDMX))
    expect(csv.split('\r\n')[1]).toContain(",'+52 55 1111 0001,")
  })
})

describe('Excel', () => {
  it('títulos en negritas, fila fija, anchos, montos con formato y textos tal cual (celdas de texto)', () => {
    const tables = buildExportTables(
      { contacts: [{ ...contact, notes: '-10 de descuento', email: null }], leads: [lead] },
      CDMX,
    )
    const [contacts, leads] = xlsxSheets(tables)
    expect(contacts?.sheet).toBe('Contactos')
    expect(contacts?.stickyRowsCount).toBe(1)
    expect(contacts?.columns).toHaveLength(11)
    expect(contacts?.columns?.[8]).toEqual({ width: 50 })
    expect(contacts?.data[0]?.[0]).toEqual({ value: 'Nombre', type: String, fontWeight: 'bold' })
    expect(contacts?.data[1]?.[2]).toBeNull() // correo vacío → celda vacía
    // Celda de texto: Excel no la evalúa como fórmula, así que no lleva el apóstrofo del CSV (se vería).
    expect(contacts?.data[1]?.[8]).toEqual({ value: '-10 de descuento', type: String })
    expect(leads?.data[1]?.[5]).toEqual({ value: 12500, type: Number, format: MONEY_FORMAT })
  })

  it('el libro se puede leer: 4 hojas con sus títulos y datos', async () => {
    const blob = await buildXlsx(
      buildExportTables(
        { contacts: [contact], leads: [lead], tasks: [task], activities: [activity] },
        CDMX,
      ),
    )
    const buffer = Buffer.from(await blob.arrayBuffer())
    const contacts = await readSheet(buffer, 'Contactos')
    expect(contacts[0]?.[0]).toBe('Nombre')
    expect(contacts[1]?.slice(0, 4)).toEqual([
      'Lucía',
      'Demo Hernández',
      'lucia.demo@example.com',
      '+52 55 1111 0001',
    ])
    const leads = await readSheet(buffer, 'Oportunidades')
    expect(leads[1]?.[5]).toBe(12500)
    expect((await readSheet(buffer, 'Tareas'))[1]?.[0]).toBe('Llamar a Lucía')
    expect((await readSheet(buffer, 'Actividades'))[1]?.[0]).toBe('Cambio de etapa')
  })

  it('textos iguales a nombres de propiedades de JavaScript ("constructor") no dañan el archivo', async () => {
    // write-excel-file 4.1.1 guardaba los textos repetidos en un objeto normal: "constructor" o "toString"
    // encontraban la función heredada y la celda quedaba inválida. patches/write-excel-file@4.1.1.patch lo corrige.
    const words = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']
    const blob = await buildXlsx(
      buildExportTables(
        {
          contacts: words.map((word, index) => ({
            ...contact,
            id: `id-${index}`,
            job_title: word,
          })),
        },
        CDMX,
      ),
    )
    const sheet = await readSheet(Buffer.from(await blob.arrayBuffer()), 'Contactos')
    const jobTitle = sheet[0]?.indexOf('Puesto') ?? -1
    expect(jobTitle).toBeGreaterThan(-1)
    expect(sheet.slice(1).map((row) => row[jobTitle])).toEqual(words)
  })
})

describe('textos', () => {
  it('conteos con singular o plural, en orden', () => {
    expect(describeExportCounts({ contacts: 120, leads: 45, tasks: 30, activities: 200 })).toBe(
      '120 contactos, 45 oportunidades, 30 tareas y 200 actividades',
    )
    expect(describeExportCounts({ activities: 1, contacts: 1 })).toBe('1 contacto y 1 actividad')
    expect(describeExportCounts({ leads: 1 })).toBe('1 oportunidad')
    expect(describeExportCounts({ tasks: 1_250, format: 'csv' })).toBe('1,250 tareas')
    expect(describeExportCounts({})).toBe('')
  })

  it('avance en el botón', () => {
    expect(exportProgressText({ phase: 'fetching', done: 0 })).toBe('Preparando…')
    expect(exportProgressText({ phase: 'fetching', done: 1 })).toBe('Preparando… 1 registro')
    expect(exportProgressText({ phase: 'fetching', done: 1260 })).toBe(
      'Preparando… 1,260 registros',
    )
    expect(exportProgressText({ phase: 'building', done: 10 })).toBe('Armando el archivo…')
  })

  it('error: no se descargó nada, por qué y si conviene intentar de nuevo', () => {
    expect(exportFailureMessage({ code: '42501', message: 'permission denied' })).toBe(
      `No se descargó nada. ${EXPORT_FORBIDDEN_MESSAGE}`,
    )
    expect(exportFailureMessage(new Error('boom'))).toBe(
      'No se descargó nada. Ocurrió un error inesperado. Intenta de nuevo.',
    )
    expect(exportFailureMessage(new TypeError('Failed to fetch'))).toBe(
      'No se descargó nada. No pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo.',
    )
    expect(exportFailureMessage({ code: 'PGRST301', message: 'JWT expired' })).toBe(
      'No se descargó nada. Tu sesión terminó. Inicia sesión de nuevo.',
    )
    expect(
      exportFailureMessage({ code: '22023', message: 'Cada lote es de 1 a 1,000 filas.' }),
    ).toBe('No se descargó nada. Cada lote es de 1 a 1,000 filas. Intenta de nuevo.')
  })
})

type Row = { id: string }
const ids = (count: number): Row[] =>
  Array.from({ length: count }, (_, index) => ({ id: `id-${String(index + 1).padStart(3, '0')}` }))

/** Lotes simulados sobre `rows` (ordenadas por id), como export_*: después de `after`, hasta `limit`. */
function fakeFetcher(rows: Row[]) {
  return vi.fn((after: string | null, limit: number) =>
    Promise.resolve(rows.filter((row) => after === null || row.id > after).slice(0, limit)),
  )
}

describe('lotes', () => {
  it('pide desde el último id recibido y para con un lote corto', async () => {
    const fetcher = fakeFetcher(ids(7))
    const progress: number[] = []
    const rows = await fetchAllInBatches(fetcher, {
      batchSize: 3,
      onBatch: (fetched) => progress.push(fetched),
    })
    expect(rows.map((row) => row.id)).toEqual(ids(7).map((row) => row.id))
    expect(fetcher.mock.calls).toEqual([
      [null, 3],
      ['id-003', 3],
      ['id-006', 3],
    ])
    expect(progress).toEqual([3, 6, 7])
  })

  it('si el total es múltiplo del lote, el último lote llega vacío y ahí para', async () => {
    const fetcher = fakeFetcher(ids(6))
    const rows = await fetchAllInBatches(fetcher, { batchSize: 3 })
    expect(rows).toHaveLength(6)
    expect(fetcher.mock.calls).toEqual([
      [null, 3],
      ['id-003', 3],
      ['id-006', 3],
    ])
    const empty = fakeFetcher([])
    expect(await fetchAllInBatches(empty, { batchSize: 3 })).toEqual([])
    expect(empty).toHaveBeenCalledTimes(1)
  })

  it('por omisión, lotes de 500', async () => {
    const fetcher = fakeFetcher(ids(2))
    await fetchAllInBatches(fetcher)
    expect(fetcher.mock.calls).toEqual([[null, 500]])
  })

  it('un lote que falla detiene todo y el error sube', async () => {
    // Como los errores de PostgREST: un objeto con código y mensaje.
    const failure = Object.assign(new Error('canceling statement due to statement timeout'), {
      code: '57014',
    })
    let calls = 0
    const fetcher = vi.fn((after: string | null, limit: number) => {
      calls += 1
      if (calls === 2) return Promise.reject(failure)
      return Promise.resolve(
        ids(9)
          .filter((row) => after === null || row.id > after)
          .slice(0, limit),
      )
    })
    await expect(fetchAllInBatches(fetcher, { batchSize: 3 })).rejects.toBe(failure)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})

describe('exportación completa (base simulada)', () => {
  const ORG = '11111111-1111-4111-8111-111111111111'

  beforeEach(() => {
    rpc.mockReset()
  })

  it('pide cada entidad por lotes, en orden, y al final registra la exportación', async () => {
    rpc.mockImplementation((name: string, args: Record<string, unknown>) => {
      if (name === 'start_data_export') {
        return Promise.resolve({ data: { contacts: 3, tasks: 1 }, error: null })
      }
      const all = name === 'export_contacts' ? ids(3) : ids(1)
      const after = (args.p_after as string | undefined) ?? null
      const limit = args.p_limit as number
      return Promise.resolve({
        data: all.filter((row) => after === null || row.id > after).slice(0, limit),
        error: null,
      })
    })
    const progress: number[] = []
    const result = await exportData({
      organizationId: ORG,
      format: 'csv',
      entities: ['tasks', 'contacts'],
      batchSize: 2,
      onProgress: ({ done }) => progress.push(done),
    })
    expect(rpc.mock.calls as unknown[][]).toEqual([
      ['export_contacts', { p_organization_id: ORG, p_limit: 2 }],
      ['export_contacts', { p_organization_id: ORG, p_limit: 2, p_after: 'id-002' }],
      ['export_tasks', { p_organization_id: ORG, p_limit: 2 }],
      [
        'start_data_export',
        { p_organization_id: ORG, p_format: 'csv', p_entities: ['contacts', 'tasks'] },
      ],
    ])
    expect(result.counts).toEqual({ contacts: 3, tasks: 1 })
    expect(result.rows.contacts).toHaveLength(3)
    expect(result.rows.tasks).toHaveLength(1)
    expect(result.rows.leads).toBeUndefined()
    expect(progress).toEqual([0, 2, 3, 4])
  })

  it('sin permiso, el primer lote falla y no se registra nada', async () => {
    const forbidden = { code: '42501', message: EXPORT_FORBIDDEN_MESSAGE }
    rpc.mockResolvedValue({ data: null, error: forbidden })
    await expect(
      exportData({ organizationId: ORG, format: 'xlsx', entities: ['contacts', 'leads'] }),
    ).rejects.toBe(forbidden)
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('si falla un lote de la segunda entidad, no devuelve nada ni registra la exportación', async () => {
    const failure = { code: '', message: 'TypeError: Failed to fetch' }
    rpc.mockImplementation((name: string) => {
      if (name === 'start_data_export') {
        return Promise.resolve({ data: { contacts: 1, leads: 1 }, error: null })
      }
      if (name === 'export_leads') return Promise.resolve({ data: null, error: failure })
      return Promise.resolve({ data: ids(1), error: null })
    })
    await expect(
      exportData({ organizationId: ORG, format: 'xlsx', entities: ['contacts', 'leads'] }),
    ).rejects.toBe(failure)
    expect(rpc.mock.calls.map(([name]) => name as string)).not.toContain('start_data_export')
  })

  it('si falla al armar el archivo, no registra la exportación', async () => {
    rpc.mockImplementation((name: string) =>
      Promise.resolve(
        name === 'start_data_export'
          ? { data: { contacts: 1 }, error: null }
          : { data: ids(1), error: null },
      ),
    )
    const failure = new Error('sin memoria')
    await expect(
      exportData({
        organizationId: ORG,
        format: 'xlsx',
        entities: ['contacts'],
        prepare: () => {
          throw failure
        },
      }),
    ).rejects.toBe(failure)
    expect(rpc.mock.calls.map(([name]) => name as string)).toEqual(['export_contacts'])
  })

  it('arma el archivo antes de registrar y devuelve lo que armó', async () => {
    const order: string[] = []
    rpc.mockImplementation((name: string) => {
      order.push(name)
      return Promise.resolve(
        name === 'start_data_export'
          ? { data: { contacts: 1 }, error: null }
          : { data: ids(1), error: null },
      )
    })
    const result = await exportData({
      organizationId: ORG,
      format: 'csv',
      entities: ['contacts'],
      prepare: (rows) => {
        order.push('prepare')
        return rows.contacts?.length
      },
    })
    expect(order).toEqual(['export_contacts', 'prepare', 'start_data_export'])
    expect(result.prepared).toBe(1)
    expect(result.counts).toEqual({ contacts: 1 })
  })
})
