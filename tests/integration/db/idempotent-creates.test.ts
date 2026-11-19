// Envíos repetidos sin duplicados (migración 20261118200000_idempotent_creates.sql), con el código real de
// cada api.ts, la llave publicable y sesiones reales contra Supabase LOCAL. Simula lo que pasa con un doble
// clic que se escapa del candado de la interfaz o un reintento después de un corte de red: la MISMA petición
// (mismo request_id) llega dos veces, en paralelo o una después de otra.
// Requiere `pnpm db:start`, `pnpm db:reset` (seed) y `pnpm env:local`.
import { randomUUID } from 'node:crypto'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { createContact } from '@/features/contacts/api'
import { emptyContactForm, toContactWrite } from '@/features/contacts/schemas'
import { createLead, getDefaultPipeline } from '@/features/leads/api'
import { createOrganization } from '@/features/organizations/api'
import { createInvitation } from '@/features/team/api'
import { createTask } from '@/features/tasks/api'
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
const RUN = `${Date.now()}${Math.floor(Math.random() * 1000)}`
const PREFIX = `ITest ${RUN}`

async function signIn(email: string, password = SEED_PASSWORD): Promise<Client> {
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

let member: Client
let orgA = ''
let freshUserId = ''

beforeAll(async () => {
  member = await signIn('member.a@example.com')
  const { data, error } = await member
    .from('organizations')
    .select('id')
    .eq('name', 'Taller Demo A')
    .single()
  if (error) throw error
  orgA = data.id
})

afterAll(() => {
  localSql(`
    delete from public.tasks where title like '${PREFIX}%';
    delete from public.leads where title like '${PREFIX}%';
    delete from public.contacts where first_name like '${PREFIX}%';
  `)
  if (freshUserId) deleteUser(freshUserId)
})

describe('el mismo envío dos veces crea un solo registro', () => {
  it('contacto: en paralelo y repetido después, mismo id y una sola fila', async () => {
    session.client = member
    const requestId = randomUUID()
    const values = toContactWrite({ ...emptyContactForm, firstName: `${PREFIX} Doble` })
    const [first, second] = await Promise.all([
      createContact(orgA, values, requestId),
      createContact(orgA, values, requestId),
    ])
    expect(second).toBe(first)
    expect(await createContact(orgA, values, requestId)).toBe(first)
    expect(
      count(`select count(*) from public.contacts where first_name = '${PREFIX} Doble';`),
    ).toBe(1)
  })

  it('contacto con correo: el reintento devuelve el suyo, no el aviso de "ya existe"', async () => {
    session.client = member
    const requestId = randomUUID()
    const values = toContactWrite({
      ...emptyContactForm,
      firstName: `${PREFIX} Con correo`,
      email: `itest.${RUN}@example.com`,
    })
    const first = await createContact(orgA, values, requestId)
    expect(await createContact(orgA, values, requestId)).toBe(first)
    // Otro formulario (otro request_id) con el mismo correo sí es un duplicado real.
    await expect(createContact(orgA, values, randomUUID())).rejects.toMatchObject({
      code: '23505',
    })
  })

  it('oportunidad: en paralelo, mismo id y una sola fila', async () => {
    session.client = member
    const pipeline = await getDefaultPipeline(orgA)
    if (!pipeline) throw new Error('La Org A no tiene embudo')
    const contactId = await createContact(
      orgA,
      toContactWrite({ ...emptyContactForm, firstName: `${PREFIX} Para oportunidad` }),
    )
    const requestId = randomUUID()
    const values = {
      contact_id: contactId,
      stage_id: pipeline.stages[0]?.id ?? '',
      title: `${PREFIX} Servicio doble`,
      value: 1500,
      next_follow_up_at: null,
      owner_id: null,
      lost_reason: null,
    }
    const results = await Promise.all([
      createLead(orgA, pipeline.id, values, requestId),
      createLead(orgA, pipeline.id, values, requestId),
      createLead(orgA, pipeline.id, values, requestId),
    ])
    expect(new Set(results).size).toBe(1)
    expect(
      count(`select count(*) from public.leads where title = '${PREFIX} Servicio doble';`),
    ).toBe(1)
  })

  it('tarea: en paralelo, misma tarea, una fila y sus responsables sin duplicar', async () => {
    session.client = member
    const memberId = (await member.auth.getUser()).data.user?.id ?? ''
    const requestId = randomUUID()
    const values = {
      title: `${PREFIX} Tarea doble`,
      description: null,
      due_at: null,
      priority: 'normal' as const,
      assignee_ids: [memberId],
    }
    const [first, second] = await Promise.all([
      createTask(orgA, values, null, requestId),
      createTask(orgA, values, null, requestId),
    ])
    expect(second).toBe(first)
    expect(count(`select count(*) from public.tasks where title = '${PREFIX} Tarea doble';`)).toBe(
      1,
    )
    expect(count(`select count(*) from public.task_assignments where task_id = '${first}';`)).toBe(
      1,
    )
  })

  it('negocio: en paralelo, el mismo negocio con un solo embudo', async () => {
    const email = `itest.org.${RUN}@example.com`
    freshUserId = createConfirmedUser(email, 'Prueba-Idem-2026', 'Prueba Doble Envío')
    session.client = await signIn(email, 'Prueba-Idem-2026')
    const requestId = randomUUID()
    const values = {
      name: `${PREFIX} Negocio`,
      sector: 'general',
      city: '',
      state: '' as const,
      phone: '',
    }
    const [first, second] = await Promise.all([
      createOrganization(values, requestId),
      createOrganization(values, requestId),
    ])
    expect(second.organizationId).toBe(first.organizationId)
    expect(
      count(`select count(*) from public.organizations where created_by = '${freshUserId}';`),
    ).toBe(1)
    expect(
      count(
        `select count(*) from public.pipelines where organization_id = '${first.organizationId}';`,
      ),
    ).toBe(1)
    // Los mensajes del giro se precargan una sola vez.
    expect(
      count(
        `select count(*) from public.message_templates where organization_id = '${first.organizationId}';`,
      ),
    ).toBe(5)
  })

  it('invitación: dos envíos al mismo correo dejan una sola, con un mensaje claro al repetir', async () => {
    // Usa el negocio recién creado (la Org A de la seed ya no tiene lugares).
    const { data } = await (session.client as Client).from('organizations').select('id').single()
    const orgId = data?.id ?? ''
    const values = { email: `invitada.${RUN}@example.com`, role: 'member' as const }
    // En paralelo, la segunda choca con el índice de pendientes por correo (23505).
    const results = await Promise.allSettled([
      createInvitation(orgId, values),
      createInvitation(orgId, values),
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    // Una después de otra, la RPC lo explica.
    await expect(createInvitation(orgId, values)).rejects.toMatchObject({
      code: 'P0001',
      message: 'Ya hay una invitación vigente para ese correo.',
    })
    expect(
      count(
        `select count(*) from public.organization_invitations where organization_id = '${orgId}';`,
      ),
    ).toBe(1)
  })
})
