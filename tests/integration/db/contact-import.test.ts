// Importación de contactos (public.import_contacts, migración 20261119100000) con el código real de
// src/features/contacts/import/* y de la bitácora (src/features/settings/api.ts), la llave publicable y sesiones
// reales contra Supabase LOCAL. Usa un negocio propio (cuenta nueva) que se borra al final con todo lo suyo.
// Requiere `pnpm db:start`, `pnpm db:reset` (seed) y `pnpm env:local`.
import { randomUUID } from 'node:crypto'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { createContact } from '@/features/contacts/api'
import { importContacts, importErrorMessage } from '@/features/contacts/import/api'
import { autoMapColumns } from '@/features/contacts/import/columns'
import { parseCsvText } from '@/features/contacts/import/csv'
import { errorRowsCsv } from '@/features/contacts/import/errors-export'
import { prepareImport } from '@/features/contacts/import/normalize'
import { describeRowResult } from '@/features/contacts/import/result'
import { emptyContactForm, toContactWrite } from '@/features/contacts/schemas'
import { listAuditEntries } from '@/features/settings/api'
import { toAuditItems } from '@/features/settings/audit'
import type { Database } from '@/types/database'

import { createConfirmedUser, deleteUser, localSql } from '../../e2e/support/local-db'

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
