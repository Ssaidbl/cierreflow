// Exportar datos (public.export_* y public.start_data_export, migración 20261119200000) con el código real de
// src/features/data-export y de la bitácora (src/features/settings), la llave publicable y sesiones reales contra
// Supabase LOCAL. Usa dos negocios propios (fixture createTenant: A y B) que se borran al final; la seed no se toca.
// Requiere `pnpm db:start`, `pnpm db:reset` (seed) y `pnpm env:local`.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  EXPORT_FORBIDDEN_MESSAGE,
  exportBatchFetchers,
  exportData,
  exportFailureMessage,
  startDataExport,
} from '@/features/data-export/api'
import {
  describeExportCounts,
  EXPORT_ENTITIES,
  type ExportEntity,
} from '@/features/data-export/catalogs'
import { buildExportTables } from '@/features/data-export/rows'
import { listAuditEntries } from '@/features/settings/api'
import { toAuditItems } from '@/features/settings/audit'
import type { Database } from '@/types/database'

import { createTenant, localSql, type Tenant } from '../../e2e/support/local-db'

type Client = SupabaseClient<Database>

const session = vi.hoisted((): { client: unknown } => ({ client: null }))
vi.mock('@/lib/supabase', () => ({
  get supabase() {
    return session.client
  },
}))

const PASSWORD = 'CierreFlow-Demo-2026'

async function signIn(email: string): Promise<Client> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
  if (!url || !key) throw new Error('Falta .env.local: ejecuta `pnpm env:local`.')
  const client = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD })
  if (error) throw new Error(`No se pudo iniciar sesión como ${email}: ${error.message}`)
  return client
}

let tenantA: Tenant
let tenantB: Tenant
const clients: Partial<Record<'owner' | 'admin' | 'member' | 'ownerB', Client>> = {}

function as(name: keyof typeof clients) {
  const client = clients[name]
  if (!client) throw new Error(`Sin sesión para ${name}`)
  session.client = client
}

const literal = (value: string) => `'${value.replaceAll("'", "''")}'`

/** Ids que la base tiene para exportar (fuera de la papelera), ordenados. */
function idsInDatabase(entity: ExportEntity, organizationId: string): string[] {
  const org = literal(organizationId)
  const sql: Record<ExportEntity, string> = {
    contacts: `select id from public.contacts where organization_id = ${org} and deleted_at is null`,
    leads: `select l.id from public.leads l join public.contacts c on c.id = l.contact_id
            where l.organization_id = ${org} and l.deleted_at is null and c.deleted_at is null`,
    tasks: `select id from public.tasks where organization_id = ${org}`,
    activities: `select id from public.activities where organization_id = ${org}`,
  }
  const output = localSql(`${sql[entity]} order by 1;`)
  return output ? output.split('\n') : []
}

/** Entradas data_export de la bitácora de un negocio: quién y qué guardó. */
function exportAuditRows(organizationId: string): { actor_id: string; changes: unknown }[] {
  const output = localSql(`
    select coalesce(json_agg(json_build_object('actor_id', actor_id, 'table_name', table_name,
                                               'changes', changes) order by id), '[]')
    from public.audit_logs
    where organization_id = ${literal(organizationId)} and action = 'data_export';`)
  return JSON.parse(output) as { actor_id: string; changes: unknown }[]
}

beforeAll(async () => {
  tenantA = createTenant()
  tenantB = createTenant()
  clients.owner = await signIn(tenantA.owner.email)
  clients.admin = await signIn(tenantA.admin.email)
  clients.member = await signIn(tenantA.member.email)
  clients.ownerB = await signIn(tenantB.owner.email)
  // Una tarea más en B, para que A y B no tengan los mismos conteos.
  localSql(`insert into public.tasks (organization_id, title, created_by)
            values (${literal(tenantB.organizationId)}, 'Tarea solo de B (prueba)', ${literal(tenantB.owner.id)});`)
}, 60_000)

afterAll(() => {
  tenantA?.cleanup()
  tenantB?.cleanup()
})

describe('exportar datos', () => {
  it('el owner exporta todo por lotes chicos y recibe cada registro exactamente una vez', async () => {
    as('owner')
    const progress: number[] = []
    const result = await exportData({
      organizationId: tenantA.organizationId,
      format: 'xlsx',
      entities: EXPORT_ENTITIES,
      batchSize: 2,
      onProgress: ({ done }) => progress.push(done),
    })
    let total = 0
    for (const entity of EXPORT_ENTITIES) {
      const rows = result.rows[entity] ?? []
      const exported = rows.map((row) => row.id)
      const expected = idsInDatabase(entity, tenantA.organizationId)
      expect(expected.length, `${entity} en la base`).toBeGreaterThan(0)
      expect(new Set(exported).size, `${entity} sin repetidos`).toBe(exported.length)
      expect([...exported].sort(), entity).toEqual(expected)
      expect(result.counts[entity], `conteo de ${entity}`).toBe(expected.length)
      total += expected.length
    }
    // Avance: empieza en 0, nunca baja y termina con el total.
    expect(progress[0]).toBe(0)
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
    expect(progress.at(-1)).toBe(total)

    // Con datos reales, las tablas llevan las etiquetas en español.
    const [contacts, leads, tasks, activities] = buildExportTables(
      result.rows,
      'America/Mexico_City',
    )
    const lucia = contacts?.rows.find((row) => row[2] === 'lucia.demo@example.com')
    expect(lucia?.slice(0, 8)).toEqual([
      'Lucía',
      'Demo Hernández',
      'lucia.demo@example.com',
      '+52 55 1111 0001',
      'Transportes Demo',
      'Gerente de flota',
      'Recomendación',
      'Olga Demo (Owner A)',
    ])
    const won = leads?.rows.find((row) => row[0] === 'Servicio de suspensión (demo)')
    expect(won?.slice(3, 6)).toEqual(['Ganado', 'Ganada', 8000])
    const followUp = tasks?.rows.find(
      (row) => row[0] === 'Llamar para dar seguimiento a la cotización (demo)',
    )
    expect(followUp?.slice(2, 4)).toEqual(['Pendiente', 'Alta'])
    expect(followUp?.[7]).toBe('Mantenimiento de flotilla (demo)')
    expect(followUp?.[8]).toBe('Mara Demo (Member A), Olga Demo (Owner A)')
    expect(activities?.rows.map((row) => row[0])).toContain('Nota')
  })

  it('el admin también puede exportar (un CSV)', async () => {
    as('admin')
    const result = await exportData({
      organizationId: tenantA.organizationId,
      format: 'csv',
      entities: ['contacts'],
      batchSize: 3,
    })
    expect(result.counts).toEqual({ contacts: 5 })
    expect(result.rows.contacts).toHaveLength(5)
    expect(Object.keys(result.rows)).toEqual(['contacts'])
  })

  it('un member no exporta: 42501 con el mensaje en español y sin entrada en la bitácora', async () => {
    as('member')
    const before = exportAuditRows(tenantA.organizationId).length
    const error = await exportData({
      organizationId: tenantA.organizationId,
      format: 'xlsx',
      entities: EXPORT_ENTITIES,
    }).catch((caught: unknown) => caught)
    expect(error).toMatchObject({ code: '42501', message: EXPORT_FORBIDDEN_MESSAGE })
    expect(exportFailureMessage(error)).toBe(`No se descargó nada. ${EXPORT_FORBIDDEN_MESSAGE}`)
    // Tampoco pidiendo un lote directamente.
    await expect(
      exportBatchFetchers.contacts(tenantA.organizationId, null, 10),
    ).rejects.toMatchObject({ code: '42501', message: EXPORT_FORBIDDEN_MESSAGE })
    expect(exportAuditRows(tenantA.organizationId)).toHaveLength(before)
  })

  it('el owner de otro negocio no exporta A, y del suyo solo recibe lo suyo', async () => {
    as('ownerB')
    const before = exportAuditRows(tenantA.organizationId).length
    await expect(
      startDataExport(tenantA.organizationId, 'csv', ['contacts']),
    ).rejects.toMatchObject({ code: '42501', message: EXPORT_FORBIDDEN_MESSAGE })
    for (const entity of EXPORT_ENTITIES) {
      await expect(
        exportBatchFetchers[entity](tenantA.organizationId, null, 10),
        entity,
      ).rejects.toMatchObject({ code: '42501' })
    }
    expect(exportAuditRows(tenantA.organizationId)).toHaveLength(before)

    const result = await exportData({
      organizationId: tenantB.organizationId,
      format: 'xlsx',
      entities: EXPORT_ENTITIES,
      batchSize: 4,
    })
    for (const entity of EXPORT_ENTITIES) {
      const exported = (result.rows[entity] ?? []).map((row) => row.id)
      expect([...exported].sort(), entity).toEqual(idsInDatabase(entity, tenantB.organizationId))
      const ofA = new Set(idsInDatabase(entity, tenantA.organizationId))
      expect(
        exported.filter((id) => ofA.has(id)),
        `${entity} de A`,
      ).toEqual([])
    }
    expect(result.rows.tasks?.map((row) => row.title)).toContain('Tarea solo de B (prueba)')
    expect(exportAuditRows(tenantB.organizationId)).toHaveLength(1)
  })

  it('la bitácora guarda solo el formato y los conteos, y la pantalla lo describe', async () => {
    const rows = exportAuditRows(tenantA.organizationId)
    // Owner (Excel) y admin (CSV); los intentos sin permiso no dejaron nada.
    expect(rows.map((row) => row.actor_id)).toEqual([tenantA.owner.id, tenantA.admin.id])
    const counts = Object.fromEntries(
      EXPORT_ENTITIES.map((entity) => [
        entity,
        idsInDatabase(entity, tenantA.organizationId).length,
      ]),
    )
    expect(rows[0]?.changes).toEqual({ ...counts, format: 'xlsx' })
    expect(rows[1]?.changes).toEqual({ contacts: 5, format: 'csv' })
    for (const row of rows) {
      expect(row).toMatchObject({ table_name: 'organizations' })
      for (const [key, value] of Object.entries(row.changes as Record<string, unknown>)) {
        if (key === 'format') expect(['xlsx', 'csv']).toContain(value)
        else {
          expect(EXPORT_ENTITIES as readonly string[]).toContain(key)
          expect(typeof value).toBe('number')
        }
      }
    }

    as('owner')
    for (const category of ['todo', 'negocio'] as const) {
      const { rows: entries } = await listAuditEntries({
        organizationId: tenantA.organizationId,
        category,
        page: 1,
      })
      const texts = toAuditItems(entries).map((item) => item.text)
      expect(texts, category).toContain('Exportó a CSV: 5 contactos')
      expect(texts, category).toContain(`Exportó datos a Excel: ${describeExportCounts(counts)}`)
    }
  })
})
