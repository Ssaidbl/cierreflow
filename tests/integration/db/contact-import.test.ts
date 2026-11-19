// Importación de contactos (public.import_contacts, migración 20261119100000) con el código real de
// src/features/contacts/import/* y de la bitácora (src/features/settings/api.ts), la llave publicable y sesiones
// reales contra Supabase LOCAL. Usa un negocio propio (cuenta nueva) que se borra al final con todo lo suyo.
// Requiere `pnpm db:start`, `pnpm db:reset` (seed) y `pnpm env:local`.
import { randomUUID } from 'node:crypto'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { createContact } from '@/features/contacts/api'
import {
  importContacts,
  importErrorMessage,
  importInBatches,
  reviewImport,
} from '@/features/contacts/import/api'
import { mergeOutcomes, splitIntoBatches } from '@/features/contacts/import/batches'
import { autoMapColumns } from '@/features/contacts/import/columns'
import { parseCsvText } from '@/features/contacts/import/csv'
import { errorRowsCsv } from '@/features/contacts/import/errors-export'
import { prepareImport } from '@/features/contacts/import/normalize'
import { describeRowResult } from '@/features/contacts/import/result'
import { emptyContactForm, toContactWrite } from '@/features/contacts/schemas'
import { listAuditEntries } from '@/features/settings/api'
import { toAuditItems } from '@/features/settings/audit'
import type { Database } from '@/types/database'

import {
  createConfirmedUser,
  createTenant,
  deleteUser,
  localSql,
  type Tenant,
} from '../../e2e/support/local-db'

type Client = SupabaseClient<Database>

const session = vi.hoisted((): { client: unknown } => ({ client: null }))
vi.mock('@/lib/supabase', () => ({
  get supabase() {
    return session.client
  },
}))

const SEED_PASSWORD = 'CierreFlow-Demo-2026'
const PASSWORD = 'Prueba-Importar-2026'
const RUN = `${Date.now()}${Math.floor(Math.random() * 1000)}`

async function signIn(email: string, password: string): Promise<Client> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
  if (!url || !key) throw new Error('Falta .env.local: ejecuta `pnpm env:local`.')
  const client = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw new Error(`No se pudo iniciar sesión como ${email}: ${error.message}`)
  return client
}

const count = (sql: string) => Number(localSql(sql))

let owner: Client
let ownerId = ''
let orgId = ''

// Correos únicos de esta corrida (el negocio es nuevo, pero así nada choca con otra corrida a medias).
const mail = (name: string) => `itest.${name}.${RUN}@example.com`

const CSV = [
  'Nombre,Apellidos,Correo,Teléfono,Origen',
  `Ana,Import,${mail('ana')},55 1111 0091,Recomendación`, // 2 lista
  'Beto,Import,,044 55 1111 0092,', // 3 lista (044 + 10 dígitos)
  `Lucía,Otra,${mail('lucia').toUpperCase()},,`, // 4 ya existe (correo)
  `Ana bis,,${mail('ana')},,`, // 5 duplicada en el archivo (fila 2, correo)
  `,Sin nombre,${mail('sin.nombre')},,`, // 6 sin nombre
  'Carla,,correo-invalido,,', // 7 correo no válido
  'Dani,,,5.51E+09,', // 8 notación científica
  'Fer,,,55 1111 0001,', // 9 ya existe (teléfono)
  'Gabi,,,5215511110091,', // 10 duplicada en el archivo (fila 2, teléfono)
  'Hugo,,,,Facebook', // 11 origen no reconocido
].join('\n')

beforeAll(async () => {
  const email = mail('owner')
  ownerId = createConfirmedUser(email, PASSWORD, 'Prueba Importación')
  owner = await signIn(email, PASSWORD)
  const { data, error } = await owner.rpc('create_organization', {
    p_name: `ITest Importación ${RUN}`,
  })
  if (error) throw error
  orgId = data
  session.client = owner
  await createContact(
    orgId,
    toContactWrite({
      ...emptyContactForm,
      firstName: 'Lucía',
      email: mail('lucia'),
      phone: '55 1111 0001',
    }),
  )
})

afterAll(() => {
  // Borra el negocio (contactos, importaciones, bitácora) y la cuenta.
  if (ownerId) deleteUser(ownerId)
})

async function prepared() {
  const table = await parseCsvText(CSV)
  return { table, ...prepareImport(table, autoMapColumns(table.headers)) }
}

describe('importar contactos', () => {
  it('la revisión explica cada fila y no guarda nada', async () => {
    session.client = owner
    const { payload, hints } = await prepared()
    const review = await importContacts({ organizationId: orgId, rows: payload, dryRun: true })
    expect(review).toMatchObject({ dry_run: true, ready: 2, duplicates: 4, invalid: 4 })
    expect(review.plan).toEqual({
      max_contacts: 500,
      active_contacts: 1,
      new_contacts: 2,
      exceeds: false,
    })
    expect(
      review.rows.map((row, index) => `${row.row} ${describeRowResult(row, hints[index])}`),
    ).toEqual([
      '2 Lista',
      '3 Lista',
      '4 Ya existe en tus contactos (mismo correo)',
      '5 Duplicada en el archivo (igual a la fila 2, por correo)',
      '6 Error: el nombre es obligatorio',
      '7 Error: correo no válido',
      '8 Error: teléfono no válido. Excel cambió el teléfono a notación científica: guarda esa columna como texto',
      '9 Ya existe en tus contactos (mismo teléfono)',
      '10 Duplicada en el archivo (igual a la fila 2, por teléfono)',
      '11 Error: origen no reconocido',
    ])
    expect(count(`select count(*) from public.contacts where organization_id = '${orgId}';`)).toBe(
      1,
    )
    expect(
      count(`select count(*) from public.contact_imports where organization_id = '${orgId}';`),
    ).toBe(0)
  })

  it('la importación real guarda las listas una sola vez aunque se repita (mismo request_id)', async () => {
    session.client = owner
    const { table, payload, hints } = await prepared()
    const requestId = randomUUID()
    const [first, second] = await Promise.all([
      importContacts({ organizationId: orgId, rows: payload, requestId, dryRun: false }),
      importContacts({ organizationId: orgId, rows: payload, requestId, dryRun: false }),
    ])
    const results = [first, second]
    expect(results.map((result) => result.replayed).sort()).toEqual([false, true])
    for (const result of results) {
      expect(result).toMatchObject({ imported: 2, duplicates: 4, invalid: 4 })
      expect(result.import_id).toBe(first.import_id)
    }
    expect(
      localSql(
        `select string_agg(first_name || ' ' || coalesce(phone, '-') || ' ' || coalesce(source, '-'), ', ' order by first_name)
         from public.contacts where organization_id = '${orgId}';`,
      ),
    ).toBe('Ana +525511110091 referral, Beto +525511110092 -, Lucía +525511110001 -')
    expect(
      count(`select count(*) from public.contact_imports where organization_id = '${orgId}';`),
    ).toBe(1)

    // Descarga de filas con error: columnas originales + Motivo, 8 filas, celdas protegidas.
    const csv = errorRowsCsv(table, first, hints).split('\r\n')
    expect(csv[0]).toBe('\uFEFFNombre,Apellidos,Correo,Teléfono,Origen,Motivo')
    expect(csv.filter(Boolean)).toHaveLength(9)
    expect(csv).toContain('Carla,,correo-invalido,,,Error: correo no válido')
  })

  it('la bitácora muestra un solo renglón resumido, en "Todo" y en "Datos del negocio"', async () => {
    session.client = owner
    const todo = await listAuditEntries({ organizationId: orgId, category: 'todo', page: 1 })
    const texts = toAuditItems(todo.rows).map((item) => item.text)
    expect(texts.filter((text) => text.startsWith('Importó'))).toEqual([
      'Importó 2 contactos (4 omitidos por duplicado, 4 con errores)',
    ])
    // Los registros de cada contacto (incluida Lucía, creada a mano) no se listan aquí.
    expect(
      todo.rows.filter((row) => row.table_name === 'contacts' && row.action !== 'contacts_import'),
    ).toEqual([])
    const negocio = await listAuditEntries({ organizationId: orgId, category: 'negocio', page: 1 })
    expect(negocio.rows.some((row) => row.action === 'contacts_import')).toBe(true)
    const equipo = await listAuditEntries({ organizationId: orgId, category: 'equipo', page: 1 })
    expect(equipo.rows.some((row) => row.action === 'contacts_import')).toBe(false)
    expect(equipo.rows.length).toBeGreaterThan(0)
  })

  it('un member no puede importar (ni revisar)', async () => {
    const member = await signIn('member.a@example.com', SEED_PASSWORD)
    const { data } = await member
      .from('organizations')
      .select('id')
      .eq('name', 'Taller Demo A')
      .single()
    session.client = member
    const error = await importContacts({
      organizationId: data?.id ?? '',
      rows: [{ row: 2, first_name: 'No debe entrar' }],
      dryRun: true,
    }).catch((caught: unknown) => caught)
    expect(error).toMatchObject({ code: '42501' })
    expect(importErrorMessage(error)).toBe(
      'Solo el propietario o un administrador puede importar contactos.',
    )
  })
})

// ── Por partes ───────────────────────────────────────────────────────────────
// La pantalla manda el archivo en partes de 200 filas (batches.ts). Negocio propio (createTenant: 5 contactos de
// prueba) con un plan de prueba de 2,000 contactos, para que quepan 1,450 filas. Todo se borra al final.
describe('importar por partes', () => {
  const planCode = `itest_big_${RUN}`
  let tenant: Tenant | null = null
  let originalPlan = ''

  const orgCount = (table: string) =>
    count(
      `select count(*) from public.${table} where organization_id = '${tenant?.organizationId ?? ''}';`,
    )

  async function partsOf(csv: string) {
    const table = await parseCsvText(csv)
    return splitIntoBatches(prepareImport(table, autoMapColumns(table.headers)).payload)
  }

  beforeAll(async () => {
    tenant = createTenant()
    originalPlan = localSql(
      `select plan_id from public.organization_subscriptions where organization_id = '${tenant.organizationId}';`,
    )
    localSql(`
      insert into public.plans (code, name, max_members, max_contacts, max_active_leads, max_pipelines, is_active)
      values ('${planCode}', 'Plan de prueba (itest)', 3, 2000, 200, 1, false);
      update public.organization_subscriptions
      set plan_id = (select id from public.plans where code = '${planCode}')
      where organization_id = '${tenant.organizationId}';
    `)
    session.client = await signIn(tenant.owner.email, SEED_PASSWORD)
  })

  afterAll(() => {
    try {
      if (tenant && originalPlan) {
        localSql(
          `update public.organization_subscriptions set plan_id = '${originalPlan}' where organization_id = '${tenant.organizationId}';`,
        )
      }
    } finally {
      tenant?.cleanup()
      localSql(`delete from public.plans where code = '${planCode}';`)
    }
  })

  it('duplicadas entre partes (las busca el navegador) y contra los contactos existentes (la base)', async () => {
    const organizationId = tenant?.organizationId ?? ''
    const table = await parseCsvText(
      [
        'Nombre,Correo,Teléfono',
        `Ana,${mail('parte.ana')},`, // 2: parte 1
        `Beto,,55 3111 0002`, // 3: parte 1
        `Ana bis,${mail('parte.ana').toUpperCase()},`, // 4: parte 2, igual a la fila 2
        'Lucía,lucia.demo@example.com,', // 5: parte 2, ya existe
        'Beto bis,,+52 1 55 3111 0002', // 6: parte 3, igual a la fila 3
      ].join('\n'),
    )
    const { payload, hints } = prepareImport(table, autoMapColumns(table.headers))
    const parts = splitIntoBatches(payload, 2)
    // Las duplicadas del archivo también se mandan (sin datos, marcadas) para que la base las cuente.
    expect(parts.batches.map((batch) => batch.rows.map((row) => row.row))).toEqual([
      [2, 3],
      [4, 5],
      [6],
    ])
    expect(parts.batches[2]?.rows).toEqual([
      { row: 6, duplicate_of_row: 3, duplicate_field: 'phone' },
    ])
    const review = await reviewImport({ organizationId, parts })
    expect(
      review.rows.map((row, index) => `${row.row} ${describeRowResult(row, hints[index])}`),
    ).toEqual([
      '2 Lista',
      '3 Lista',
      '4 Duplicada en el archivo (igual a la fila 2, por correo)',
      '5 Ya existe en tus contactos (mismo correo)',
      '6 Duplicada en el archivo (igual a la fila 3, por teléfono)',
    ])
    expect(review).toMatchObject({ ready: 2, duplicates: 3, invalid: 0 })
    expect(review.plan).toEqual({
      max_contacts: 2000,
      active_contacts: 5,
      new_contacts: 2,
      exceeds: false,
    })
    expect(orgCount('contacts')).toBe(5)
  })

  it('450 filas en 3 partes; repetir la importación con las mismas filas no crea nada', async () => {
    const organizationId = tenant?.organizationId ?? ''
    const csv = [
      'Nombre,Correo,Teléfono',
      ...Array.from(
        { length: 450 },
        (_, index) =>
          `Parte ${index},${mail(`parte.${index}`)},55 3${String(index).padStart(7, '0')}`,
      ),
    ].join('\n')
    const parts = await partsOf(csv)
    expect(parts.batches.map((batch) => batch.rows.length)).toEqual([200, 200, 50])

    const review = await reviewImport({ organizationId, parts })
    expect(review).toMatchObject({ ready: 450, duplicates: 0, invalid: 0 })
    expect(review.plan).toEqual({
      max_contacts: 2000,
      active_contacts: 5,
      new_contacts: 450,
      exceeds: false,
    })

    const first = await importInBatches({ organizationId, parts })
    expect(first.map((outcome) => outcome.status)).toEqual(['done', 'done', 'done'])
    expect(mergeOutcomes(parts, first)).toMatchObject({
      imported: 450,
      notImported: 0,
      failed: [],
      replayed: [],
      allReplayed: false,
    })
    expect(orgCount('contacts')).toBe(455)
    expect(orgCount('contact_imports')).toBe(3)

    // Como después de recargar la página y volver a subir el mismo archivo: mismas partes → mismos
    // identificadores → la base devuelve lo guardado y no importa nada otra vez.
    const again = await partsOf(csv)
    const second = await importInBatches({ organizationId, parts: again })
    const summary = mergeOutcomes(again, second)
    expect(summary).toMatchObject({ imported: 450, allReplayed: true, failed: [] })
    expect(summary.replayed).toEqual([{ firstRow: 2, lastRow: 451 }])
    expect(orgCount('contacts')).toBe(455)
    expect(orgCount('contact_imports')).toBe(3)
  })

  it('1,000 filas con notas largas: revisión e importación en 5 partes', async () => {
    const organizationId = tenant?.organizationId ?? ''
    const note = 'Nota larga de prueba para medir la importación por partes. '.repeat(70).trim()
    expect(note.length).toBeGreaterThan(4000)
    const csv = [
      'Nombre,Correo,Notas',
      ...Array.from({ length: 1000 }, (_, index) => `Mil ${index},${mail(`mil.${index}`)},${note}`),
    ].join('\n')
    const parts = await partsOf(csv)
    expect(parts.batches).toHaveLength(5)

    const started = performance.now()
    const review = await reviewImport({ organizationId, parts })
    const reviewed = performance.now()
    const outcomes = await importInBatches({ organizationId, parts })
    const finished = performance.now()
    console.info(
      `1,000 filas con notas de ${note.length} caracteres: revisión ${Math.round(reviewed - started)} ms, ` +
        `importación ${Math.round(finished - reviewed)} ms`,
    )

    expect(review).toMatchObject({ ready: 1000, duplicates: 0, invalid: 0 })
    expect(review.plan).toMatchObject({ active_contacts: 455, new_contacts: 1000, exceeds: false })
    expect(mergeOutcomes(parts, outcomes)).toMatchObject({ imported: 1000, failed: [] })
    expect(orgCount('contacts')).toBe(1455)
    expect(orgCount('contact_imports')).toBe(8)
    expect(
      count(
        `select count(*) from public.contacts where organization_id = '${organizationId}' and char_length(notes) = ${note.length};`,
      ),
    ).toBe(1000)
  }, 120_000)
})
