// Revisión de seguridad independiente (sesión 9) contra Supabase LOCAL, con sesiones reales de la seed y la
// API de datos real (PostgREST, RPC y GraphQL), no con `set role`. Cada prueba afirma el comportamiento SEGURO:
// si falla, demuestra un hallazgo (docs/SECURITY.md §8).
// Requiere `pnpm db:start`, `pnpm db:reset` (seed) y `pnpm env:local`.
import { spawnSync } from 'node:child_process'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { findDuplicates, listContacts } from '@/features/contacts/api'
import { listLeads, searchContactOptions } from '@/features/leads/api'
import { errorCode } from '@/lib/errors'
import type { Database } from '@/types/database'

import { localSql } from '../../e2e/support/local-db'

type Client = SupabaseClient<Database>

const session = vi.hoisted((): { client: unknown } => ({ client: null }))
vi.mock('@/lib/supabase', () => ({
  get supabase() {
    return session.client
  },
}))

const SEED_PASSWORD = 'CierreFlow-Demo-2026'
const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
const RANDOM_ORG = '00000000-0000-4000-8000-00000000abcd'

async function signIn(email: string): Promise<{ client: Client; token: string }> {
  if (!URL_ || !KEY) throw new Error('Falta .env.local: ejecuta `pnpm env:local`.')
  const client = createClient<Database>(URL_, KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await client.auth.signInWithPassword({ email, password: SEED_PASSWORD })
  if (error) throw new Error(`No se pudo iniciar sesión como ${email}: ${error.message}`)
  return { client, token: data.session.access_token }
}

let ownerB: Client
let ownerBToken: string
let adminA: Client
let memberA: Client
const A = {
  org: '',
  orgB: '',
  pipeline: '',
  stage: '',
  task: '',
  contact: '',
  memberId: '',
  ownerBId: '',
}

// Huella de los datos de la Org A: si algún intento de B escribe algo, cambia.
function fingerprintA(): string {
  return localSql(`
    select md5(string_agg(t, '|' order by t)) from (
      select 'c' || id || first_name || coalesce(email, '') || coalesce(deleted_at::text, '') as t
        from public.contacts where organization_id = '${A.org}'
      union all select 't' || id || title || status from public.tasks where organization_id = '${A.org}'
      union all select 's' || id || name || position from public.pipeline_stages where organization_id = '${A.org}'
      union all select 'm' || user_id || role from public.organization_members where organization_id = '${A.org}'
      union all select 'i' || id from public.organization_invitations where organization_id = '${A.org}'
      union all select 'l' || id || stage_id from public.leads where organization_id = '${A.org}'
    ) x`)
}

beforeAll(async () => {
  ;({ client: ownerB, token: ownerBToken } = await signIn('owner.b@example.com'))
  ;({ client: adminA } = await signIn('admin.a@example.com'))
  ;({ client: memberA } = await signIn('member.a@example.com'))
  const row = (sql: string) => localSql(sql)
  A.org = row(`select id from public.organizations where name = 'Taller Demo A'`)
  A.orgB = row(`select id from public.organizations where name = 'Taller Demo B'`)
  A.pipeline = row(
    `select id from public.pipelines where organization_id = '${A.org}' and is_default`,
  )
  A.stage = row(
    `select id from public.pipeline_stages where pipeline_id = '${A.pipeline}' and stage_type = 'open' order by position limit 1`,
  )
  A.task = row(`select id from public.tasks where organization_id = '${A.org}' limit 1`)
  A.contact = row(
    `select id from public.contacts where organization_id = '${A.org}' and deleted_at is null limit 1`,
  )
  A.memberId = row(`select id from auth.users where email = 'member.a@example.com'`)
  A.ownerBId = row(`select id from auth.users where email = 'owner.b@example.com'`)
  for (const [name, value] of Object.entries(A)) {
    if (!value) throw new Error(`La seed no tiene ${name}: ejecuta \`pnpm db:reset\`.`)
  }
})

describe('owner.b (Org B) contra la Org A, por la API real', () => {
  it('las funciones del Inicio responden 42501, igual que para un negocio inventado', async () => {
    const calls = [
      (org: string) => ownerB.rpc('dashboard_summary', { p_organization_id: org }),
      (org: string) => ownerB.rpc('dashboard_pipeline_value', { p_organization_id: org }),
      (org: string) => ownerB.rpc('dashboard_recent_activity', { p_organization_id: org }),
    ]
    for (const call of calls) {
      const real = await call(A.org)
      const fake = await call(RANDOM_ORG)
      expect(real.data).toBeNull()
      expect(errorCode(real.error)).toBe('42501')
      expect(real.error?.message).toBe(fake.error?.message)
    }
  })

  it('no lee nada de A en tablas, vistas ni bitácora (filtrando por el id de A)', async () => {
    const sources = [
      'audit_logs',
      'usage_events',
      'organization_subscriptions',
      'organization_invitations',
      'organization_members',
      'organization_settings',
      'pipelines',
      'pipeline_stages',
      'contacts',
      'leads',
      'activities',
      'tasks',
      'task_assignments',
      'lead_list',
      'contact_timeline',
      'task_list',
    ] as const
    // Sin tipos por tabla: todas tienen organization_id, pero el cliente tipado no lo sabe sobre la unión.
    const untyped = ownerB as unknown as SupabaseClient
    for (const source of sources) {
      const { data, error } = await untyped
        .from(source)
        .select('organization_id')
        .eq('organization_id', A.org)
      expect(error, source).toBeNull()
      expect(data, source).toEqual([])
    }
    const orgs = await ownerB.from('organizations').select('id').eq('id', A.org)
    expect(orgs.data).toEqual([])
  })

  it('la bitácora completa de B (sin filtros, por REST y GraphQL) no trae ningún registro de A', async () => {
    const rest = await ownerB
      .from('audit_logs')
      .select('organization_id, actor_label, subject_label')
    expect(rest.error).toBeNull()
    expect(rest.data?.length).toBeGreaterThan(0)
    expect(rest.data?.every((entry) => entry.organization_id === A.orgB)).toBe(true)
    // Nada de A se cuela en las etiquetas legibles (nombres y correos guardados en el momento).
    expect(JSON.stringify(rest.data)).not.toMatch(/\.a@example\.com|Taller Demo A/)

    const graphql = await fetch(`${URL_}/graphql/v1`, {
      method: 'POST',
      headers: {
        apikey: KEY ?? '',
        Authorization: `Bearer ${ownerBToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        query:
          '{ audit_logsCollection(first: 1000) { edges { node { organization_id actor_label } } } }',
      }),
    })
    const body = await graphql.text()
    expect(graphql.status).toBe(200)
    expect(body).not.toContain(A.org)
    expect(body).not.toMatch(/\.a@example\.com/)
  })

  it('no escribe nada en A: inserts, updates, deletes y RPC fallan o afectan 0 filas', async () => {
    const before = fingerprintA()

    const insertContact = await ownerB
      .from('contacts')
      .insert({ organization_id: A.org, first_name: 'Intruso' })
    expect(errorCode(insertContact.error)).toBe('42501')
    const insertNote = await ownerB
      .from('activities')
      .insert({ organization_id: A.org, contact_id: A.contact, type: 'note', body: 'intrusa' })
    expect(errorCode(insertNote.error)).toBe('42501')

    const update = await ownerB
      .from('contacts')
      .update({ first_name: 'Cambiado por B' })
      .eq('organization_id', A.org)
      .select('id')
    expect(update.error).toBeNull()
    expect(update.data).toEqual([])
    const softDelete = await ownerB
      .from('contacts')
      .update({ deleted_at: new Date().toISOString() })
      .eq('organization_id', A.org)
      .select('id')
    expect(softDelete.data).toEqual([])
    const deleteTasks = await ownerB
      .from('tasks')
      .delete({ count: 'exact' })
      .eq('organization_id', A.org)
    expect(deleteTasks.count).toBe(0)
    const removeMember = await ownerB
      .from('organization_members')
      .delete({ count: 'exact' })
      .eq('organization_id', A.org)
    expect(removeMember.count).toBe(0)

    const rpcs = [
      ownerB.rpc('create_task', { p_organization_id: A.org, p_title: 'Intrusa' }),
      ownerB.rpc('add_pipeline_stage', { p_pipeline_id: A.pipeline, p_name: 'Intrusa' }),
      ownerB.rpc('reorder_pipeline_stages', { p_pipeline_id: A.pipeline, p_stage_ids: [A.stage] }),
      ownerB.rpc('create_invitation', {
        p_organization_id: A.org,
        p_email: 'intruso.b@example.com',
        p_role: 'member',
      }),
      ownerB.rpc('change_member_role', {
        p_organization_id: A.org,
        p_user_id: A.memberId,
        p_role: 'admin',
      }),
      ownerB.rpc('transfer_ownership', { p_organization_id: A.org, p_new_owner_id: A.ownerBId }),
    ]
    for (const result of await Promise.all(rpcs)) {
      expect(errorCode(result.error), result.error?.message).toBe('42501')
    }
    const updateTask = await ownerB.rpc('update_task', {
      p_task_id: A.task,
      p_title: 'Cambiada por B',
      p_description: '',
      p_due_at: null as unknown as string,
      p_priority: 'normal',
      p_assignee_ids: [],
    })
    expect(updateTask.error?.message).toBe('Esta tarea ya no está disponible.')

    expect(fingerprintA()).toBe(before)
  })
})

describe('Bitácora y roles dentro de A', () => {
  it('admin.a no ve la bitácora de B y member.a no ve la de su propio negocio', async () => {
    const adminSeesB = await adminA.from('audit_logs').select('id').eq('organization_id', A.orgB)
    expect(adminSeesB.data).toEqual([])
    const memberSeesA = await memberA.from('audit_logs').select('id').eq('organization_id', A.org)
    expect(memberSeesA.data).toEqual([])
  })

  it('un UPDATE sin filtros por la API se rechaza (pg-safeupdate): las políticas de autor no se esquivan', async () => {
    // activities_update/delete no repiten "contacto visible": se apoyan en que un UPDATE/DELETE con WHERE
    // también aplica la política SELECT. Sin WHERE no la aplicaría; la API exige WHERE (safeupdate).
    const update = await memberA.from('activities').update({ body: 'sin filtro' })
    expect(update.error?.message).toMatch(/requires a WHERE clause/)
    const remove = await memberA.from('activities').delete()
    expect(remove.error?.message).toMatch(/requires a WHERE clause/)
  })
})

describe('Invitaciones: límite de usuarios bajo concurrencia', () => {
  it('8 invitaciones simultáneas a la Org B (1 miembro, plan de 3) crean exactamente 2', async () => {
    const run = `${Date.now()}${Math.floor(Math.random() * 1000)}`
    const used = () =>
      Number(
        localSql(`select (select count(*) from public.organization_members where organization_id = '${A.orgB}')
                       + (select count(*) from public.organization_invitations where organization_id = '${A.orgB}'
                          and accepted_at is null and revoked_at is null and expires_at > now())`),
      )
    expect(used(), 'la seed debe dejar a la Org B con 1 de 3 lugares').toBe(1)

    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        ownerB.rpc('create_invitation', {
          p_organization_id: A.orgB,
          p_email: `concurrente.${run}.${index}@example.com`,
          p_role: 'member',
        }),
      ),
    )
    try {
      const created = results.filter((result) => !result.error)
      const rejected = results.filter((result) => result.error)
      expect(created).toHaveLength(2)
      for (const result of rejected) {
        expect(result.error?.message).toBe(
          'Tu plan permite hasta 3 miembros, contando las invitaciones pendientes.',
        )
      }
      expect(used()).toBe(3)
    } finally {
      // Deja la Org B como estaba (las cancela su owner, como en la interfaz).
      await ownerB
        .from('organization_invitations')
        .update({ revoked_at: new Date().toISOString() })
        .eq('organization_id', A.orgB)
        .like('email', `concurrente.${run}.%`)
    }
    expect(used()).toBe(1)
  })
})

describe('Datos personales en logs', () => {
  // S9-4 (corregido en la sesión 9, decisión del usuario): las búsquedas y la revisión de duplicados mandaban el
  // correo, el teléfono o el nombre en la URL (GET con filtros de PostgREST), y el gateway de la API (Kong en
  // local; los "API logs" del proyecto en Supabase Cloud) guarda la URL completa. Ahora van por RPC en el
  // cuerpo de un POST. Se prueba con el código real de la interfaz.
  it('S9-4: buscar y revisar duplicados no deja nombres, correos ni teléfonos en los logs de la API', async () => {
    const since = new Date(Date.now() - 2_000).toISOString()
    const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`
    const email = `privado.${unique}@example.com`
    const phone = `+5255${unique.slice(-8)}`
    const name = `zuleika${unique}`
    session.client = memberA
    await findDuplicates(A.org, { email, phone, displayName: `Zuleika${unique}` })
    await listContacts({ organizationId: A.org, search: email })
    await listContacts({ organizationId: A.org, search: name })
    await searchContactOptions(A.org, name)
    await listLeads({ organizationId: A.org, search: name })
    // Kong escribe su registro al terminar la respuesta.
    await new Promise((resolve) => setTimeout(resolve, 500))
    const logs = readGatewayLogs(since)
    // Las peticiones sí pasaron por el gateway…
    for (const rpc of ['find_contact_duplicates', 'search_contacts', 'search_leads']) {
      expect(logs).toContain(`POST /rest/v1/rpc/${rpc}`)
    }
    // …pero ningún dato personal quedó en lo registrado, en ninguna codificación.
    for (const value of [email, phone, name, unique.slice(-8)]) {
      expect(logs).not.toContain(value)
      expect(logs).not.toContain(encodeURIComponent(value))
    }
  })
})

/** Registro de acceso del gateway local (Kong), stdout y stderr, desde `since`. */
function readGatewayLogs(since: string): string {
  const result = spawnSync('docker', ['logs', '--since', since, 'supabase_kong_cierreflow'], {
    encoding: 'utf8',
  })
  if (result.status !== 0) throw new Error(`docker logs falló: ${result.stderr}`)
  return `${result.stdout}${result.stderr}`
}
