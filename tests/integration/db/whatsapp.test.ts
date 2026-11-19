// "Enviar WhatsApp" (enlaces wa.me) contra Supabase LOCAL con el código real de cada api.ts, la llave publicable
// y sesiones reales: las vistas traen el teléfono del contacto, el registro "Mensaje de WhatsApp" se guarda con su
// metadata (y la base rechaza cualquier otra forma), y el próximo seguimiento queda en la oportunidad o en una
// tarea. Usa un negocio propio (createTenant, copia de "Taller Demo A") que se borra al terminar: la seed no se
// toca. Requiere `pnpm db:start` con la migración 20261119100000 aplicada y `pnpm env:local`.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { createActivity, listActivities, updateActivity } from '@/features/activities/api'
import {
  getDefaultPipeline,
  getLead,
  listBoardLeads,
  listLeads,
  updateLead,
} from '@/features/leads/api'
import { listMessageTemplates } from '@/features/message-templates/api'
import { createTask, listOverdueTasks } from '@/features/tasks/api'
import { followUpTaskTitle, whatsAppMetadata } from '@/features/whatsapp/mutations'
import { newRequestId } from '@/lib/idempotency'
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

let tenant: Tenant
let org = ''
let luciaId = ''
let leadId = ''
let ernestoId = ''

beforeAll(async () => {
  tenant = createTenant()
  org = tenant.organizationId
  session.client = await signIn(tenant.member.email)
  const one = (sql: string) => localSql(sql)
  luciaId = one(
    `select id from public.contacts where organization_id = '${org}' and email = 'lucia.demo@example.com';`,
  )
  ernestoId = one(
    `select id from public.contacts where organization_id = '${org}' and email = 'ernesto.demo@example.com';`,
  )
  leadId = one(
    `select id from public.leads where organization_id = '${org}' and title = 'Mantenimiento de flotilla (demo)';`,
  )
})

afterAll(() => {
  // El negocio se borra con todo lo suyo (actividades, tareas, bitácora) y las tres cuentas.
  tenant?.cleanup()
})

describe('las vistas traen el teléfono y el nombre del contacto', () => {
  it('oportunidades: ficha, tablero y lista (search_leads)', async () => {
    const lead = await getLead(org, leadId)
    expect(lead).toMatchObject({ contact_phone: '+525511110001', contact_first_name: 'Lucía' })

    const pipeline = await getDefaultPipeline(org)
    const board = await listBoardLeads(org, pipeline?.id ?? '', new Date(Date.now() - 30 * 864e5))
    expect(board.find((item) => item.id === leadId)?.contact_phone).toBe('+525511110001')
    const noPhone = board.find((item) => item.title === 'Convenio de refacciones (demo)')
    expect(noPhone).toMatchObject({ contact_phone: null, contact_first_name: 'Refaccionaria' })

    const { leads } = await listLeads({ organizationId: org, search: 'mantenimiento' })
    expect(leads.map((item) => [item.title, item.contact_phone])).toEqual([
      ['Mantenimiento de flotilla (demo)', '+525511110001'],
    ])
  })

  it('tareas vencidas: el contacto de la oportunidad ligada', async () => {
    const { tasks } = await listOverdueTasks(org, new Date())
    expect(
      tasks.find((task) => task.title === 'Llamar para dar seguimiento a la cotización (demo)'),
    ).toMatchObject({ contact_phone: '+525511110001', contact_first_name: 'Lucía' })
    expect(
      tasks.find((task) => task.title === 'Llamar a cliente demo para confirmar cita'),
    ).toMatchObject({ contact_phone: null, contact_first_name: null })
  })

  it('el negocio nuevo trae las plantillas del giro "Servicios en general"', async () => {
    const names = (await listMessageTemplates(org)).map((item) => item.name)
    expect(names).toContain('Seguimiento de cotización')
  })
})

describe('registro "Mensaje de WhatsApp"', () => {
  const record = {
    id: 'p1',
    contactId: '',
    leadId: '',
    leadActive: true,
    contactFirstName: 'Lucía',
    text: 'Hola Lucía, ¿pudiste revisar la cotización?\nSaludos 👍',
    templateName: 'Seguimiento de cotización',
    createdAt: Date.now(),
  }

  it('un member lo registra en la oportunidad y se ve en ambos historiales con su metadata', async () => {
    await createActivity(
      org,
      { kind: 'lead', id: leadId },
      {
        type: 'whatsapp',
        body: record.text,
        metadata: whatsAppMetadata({ ...record, contactId: luciaId, leadId }),
      },
    )
    const ofLead = await listActivities(org, { kind: 'lead', id: leadId })
    const saved = ofLead.find((item) => item.type === 'whatsapp')
    expect(saved).toMatchObject({
      body: record.text,
      metadata: { via: 'wa_link', template_name: 'Seguimiento de cotización' },
      created_by: tenant.member.id,
    })
    const ofContact = await listActivities(org, { kind: 'contact', id: luciaId })
    expect(ofContact.find((item) => item.id === saved?.id)?.lead_id).toBe(leadId)

    // Su tipo no se puede cambiar (la metadata de WhatsApp no vale en una nota).
    await expect(
      updateActivity(org, saved?.id ?? '', { type: 'note', body: 'Otra cosa' }),
    ).rejects.toMatchObject({ code: '23514' })
    // El texto sí (lo edita su autor).
    await updateActivity(org, saved?.id ?? '', { type: 'whatsapp', body: 'Texto corregido' })
  })

  it('la base rechaza otra forma de metadata', async () => {
    const insert = (type: 'whatsapp' | 'note', metadata: unknown) =>
      (session.client as Client).from('activities').insert({
        organization_id: org,
        contact_id: luciaId,
        type,
        body: 'Prueba',
        metadata: metadata as Database['public']['Tables']['activities']['Insert']['metadata'],
      })
    for (const [type, metadata] of [
      ['whatsapp', { via: 'otro' }],
      ['whatsapp', { via: 'wa_link', extra: 1 }],
      ['whatsapp', { via: 'wa_link', template_name: '' }],
      ['whatsapp', { via: 'wa_link', template_name: 'x'.repeat(61) }],
      ['note', { via: 'wa_link' }],
    ] as const) {
      const { error } = await insert(type, metadata)
      expect(error?.code, JSON.stringify(metadata)).toBe('23514')
    }
  })
})

describe('próximo seguimiento', () => {
  it('con oportunidad activa: su próximo seguimiento', async () => {
    const dueAt = new Date(Date.now() + 2 * 864e5)
    await updateLead(org, leadId, { next_follow_up_at: dueAt.toISOString() })
    expect((await getLead(org, leadId))?.next_follow_up_at).toBeTruthy()
    expect(
      localSql(
        `select next_follow_up_at = '${dueAt.toISOString()}'::timestamptz from public.leads where id = '${leadId}';`,
      ),
    ).toBe('t')
  })

  it('sin oportunidad: una tarea ligada al contacto y asignada a quien envió (sin duplicar)', async () => {
    const requestId = newRequestId()
    const values = {
      title: followUpTaskTitle('Ernesto'),
      description: null,
      due_at: new Date(Date.now() + 864e5).toISOString(),
      priority: 'normal' as const,
      assignee_ids: [tenant.member.id],
    }
    const target = { kind: 'contact', id: ernestoId } as const
    const first = await createTask(org, values, target, requestId)
    const again = await createTask(org, values, target, requestId)
    expect(again).toBe(first)
    expect(
      localSql(`
        select t.contact_id || '|' || (select string_agg(a.user_id::text, ',') from public.task_assignments a
                                       where a.task_id = t.id)
        from public.tasks t where t.organization_id = '${org}' and t.title = 'Dar seguimiento por WhatsApp a Ernesto';`),
    ).toBe(`${ernestoId}|${tenant.member.id}`)
  })
})
