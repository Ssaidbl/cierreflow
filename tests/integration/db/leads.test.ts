// Integración del módulo de oportunidades contra Supabase LOCAL: el código real de src/features/leads/api.ts
// (y de activities y contacts), con la llave publicable y la sesión de cada usuario de la seed.
// Requiere `pnpm db:start`, `pnpm db:reset` (seed) y `pnpm env:local`.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { createActivity, listActivities } from '@/features/activities/api'
import { createContact, softDeleteContact } from '@/features/contacts/api'
import { emptyContactForm, toContactWrite } from '@/features/contacts/schemas'
import {
  createLead,
  getDefaultPipeline,
  getLead,
  listBoardLeads,
  listContactLeads,
  listLeads,
  moveLeadToStage,
  restoreLead,
  softDeleteLead,
  updateLead,
  type Pipeline,
} from '@/features/leads/api'
import { leadErrorMessage } from '@/features/leads/errors'
import type { LeadWrite } from '@/features/leads/schemas'
import { listTeamMembers } from '@/features/organizations/team'
import { toUserMessage } from '@/lib/errors'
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
const RUN = `${Date.now()}${Math.floor(Math.random() * 1000)}`
const PREFIX = `ITest ${RUN}`
const clients: Record<string, Client> = {}

async function signIn(email: string): Promise<Client> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
  if (!url || !key) throw new Error('Falta .env.local: ejecuta `pnpm env:local`.')
  const client = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await client.auth.signInWithPassword({ email, password: SEED_PASSWORD })
  if (error) throw new Error(`No se pudo iniciar sesión como ${email}: ${error.message}`)
  return client
}

function as(name: 'owner' | 'admin' | 'member' | 'ownerB') {
  const client = clients[name]
  if (!client) throw new Error(`Sin sesión para ${name}`)
  session.client = client
}

let orgA = ''
let pipeline: Pipeline
let contactId = ''
let memberId = ''
let ownerBId = ''

const stage = (name: string) => {
  const found = pipeline.stages.find((item) => item.name === name)
  if (!found) throw new Error(`Sin etapa ${name}`)
  return found
}

const write = (title: string, overrides: Partial<LeadWrite> = {}): LeadWrite => ({
  contact_id: contactId,
  stage_id: stage('Nuevo').id,
  title: `${PREFIX} ${title}`,
  value: 0,
  next_follow_up_at: null,
  owner_id: null,
  lost_reason: null,
  ...overrides,
})

beforeAll(async () => {
  clients.owner = await signIn('owner.a@example.com')
  clients.admin = await signIn('admin.a@example.com')
  clients.member = await signIn('member.a@example.com')
  clients.ownerB = await signIn('owner.b@example.com')
  const { data, error } = await clients.member
    .from('organizations')
    .select('id')
    .eq('name', 'Taller Demo A')
    .single()
  if (error) throw error
  orgA = data.id
  as('member')
  const found = await getDefaultPipeline(orgA)
  if (!found) throw new Error('La Org A no tiene embudo')
  pipeline = found
  contactId = await createContact(
    orgA,
    toContactWrite({ ...emptyContactForm, firstName: `${PREFIX} Ramón`, lastName: 'Ñandú' }),
  )
  const team = await listTeamMembers(orgA)
  memberId = team.find((item) => item.email === 'member.a@example.com')?.userId ?? ''
  ownerBId = localSql(`select id from auth.users where email = 'owner.b@example.com';`)
})

afterAll(() => {
  // Borrado físico de lo que creó esta corrida (solo base local; la API no permite borrar).
  localSql(`
    delete from public.leads where title like '${PREFIX}%';
    delete from public.contacts where first_name like '${PREFIX}%';`)
})

describe('embudo', () => {
  it('el embudo por defecto trae sus 6 etapas en orden', () => {
    expect(pipeline.stages.map((item) => [item.name, item.stage_type])).toEqual([
      ['Nuevo', 'open'],
      ['Contactado', 'open'],
      ['Cotización enviada', 'open'],
      ['Negociación', 'open'],
      ['Ganado', 'won'],
      ['Perdido', 'lost'],
    ])
  })
})

describe('crear, buscar y filtrar', () => {
  let leadId = ''

  beforeAll(async () => {
    as('member')
    leadId = await createLead(
      orgA,
      pipeline.id,
      write('Afinación mayor', {
        value: 12500.5,
        owner_id: memberId,
        next_follow_up_at: new Date(Date.now() - 3_600_000).toISOString(),
      }),
    )
  })

  it('la oportunidad guarda el valor exacto, el contacto y queda activa', async () => {
    as('member')
    const lead = await getLead(orgA, leadId)
    expect(lead).toMatchObject({
      value: 12500.5,
      status: 'open',
      closed_at: null,
      contact_name: `${PREFIX} Ramón Ñandú`,
      owner_id: memberId,
    })
  })

  it('busca por servicio y por contacto, sin acentos', async () => {
    as('member')
    const byTitle = await listLeads({ organizationId: orgA, search: `${PREFIX} afinacion` })
    expect(byTitle.leads.map((lead) => lead.id)).toEqual([leadId])
    const byContact = await listLeads({ organizationId: orgA, search: `${PREFIX} ramon nandu` })
    expect(byContact.leads.map((lead) => lead.id)).toEqual([leadId])
  })

  it('filtra por etapa, responsable y seguimiento vencido o pendiente', async () => {
    as('member')
    const inNew = await listLeads({
      organizationId: orgA,
      stageId: stage('Nuevo').id,
      pageSize: 100,
    })
    expect(inNew.leads.every((lead) => lead.stage_id === stage('Nuevo').id)).toBe(true)
    expect(inNew.leads.some((lead) => lead.id === leadId)).toBe(true)
    const mine = await listLeads({ organizationId: orgA, ownerId: memberId, pageSize: 100 })
    expect(mine.leads.every((lead) => lead.owner_id === memberId)).toBe(true)
    const overdue = await listLeads({ organizationId: orgA, followUp: 'vencido', pageSize: 100 })
    expect(overdue.leads.some((lead) => lead.id === leadId)).toBe(true)
    expect(
      overdue.leads.every(
        (lead) =>
          lead.status === 'open' &&
          lead.next_follow_up_at !== null &&
          new Date(lead.next_follow_up_at) < new Date(),
      ),
    ).toBe(true)
    const pending = await listLeads({ organizationId: orgA, followUp: 'pendiente', pageSize: 100 })
    // La seed tiene "Afinación mayor (demo)" sin fecha: pendiente pero no vencida.
    expect(pending.leads.some((lead) => lead.next_follow_up_at === null)).toBe(true)
    expect(pending.total).toBeGreaterThan(overdue.total)
  })

  it('el tablero ordena por próximo seguimiento (vencidas primero, sin fecha al final)', async () => {
    as('member')
    const board = await listBoardLeads(orgA, pipeline.id, new Date(Date.now() - 30 * 86_400_000))
    const inNew = board.filter((lead) => lead.stage_id === stage('Nuevo').id)
    const dates = inNew.map((lead) => lead.next_follow_up_at)
    const firstNull = dates.indexOf(null)
    expect(firstNull === -1 || dates.slice(firstNull).every((date) => date === null)).toBe(true)
    const withDate = dates.filter((date): date is string => date !== null)
    expect(withDate).toEqual([...withDate].sort())
  })

  it('la ficha del contacto lista sus oportunidades', async () => {
    as('member')
    const leads = await listContactLeads(orgA, contactId)
    expect(leads.map((lead) => lead.id)).toContain(leadId)
  })

  it('otro negocio no la ve', async () => {
    as('ownerB')
    expect(await getLead(orgA, leadId)).toBeNull()
    expect((await listLeads({ organizationId: orgA })).total).toBe(0)
  })
})

describe('cambios de etapa e historial', () => {
  let leadId = ''

  beforeAll(async () => {
    as('member')
    leadId = await createLead(orgA, pipeline.id, write('Frenos'))
  })

  it('ganar guarda closed_at, perder guarda el motivo y reabrir limpia ambos; cada cambio queda en el historial', async () => {
    as('member')
    await moveLeadToStage(orgA, leadId, stage('Contactado').id)
    await moveLeadToStage(orgA, leadId, stage('Ganado').id)
    const won = await getLead(orgA, leadId)
    expect(won?.status).toBe('won')
    expect(won?.closed_at).not.toBeNull()

    await moveLeadToStage(orgA, leadId, stage('Perdido').id, 'Eligió otro taller')
    const lost = await getLead(orgA, leadId)
    expect(lost).toMatchObject({ status: 'lost', lost_reason: 'Eligió otro taller' })

    await moveLeadToStage(orgA, leadId, stage('Nuevo').id)
    expect(await getLead(orgA, leadId)).toMatchObject({
      status: 'open',
      closed_at: null,
      lost_reason: null,
    })

    const history = await listActivities(orgA, { kind: 'lead', id: leadId })
    const changes = history.filter((item) => item.type === 'stage_change')
    expect(changes).toHaveLength(4)
    expect(changes.map((item) => item.metadata.to_stage_name)).toEqual([
      'Nuevo',
      'Perdido',
      'Ganado',
      'Contactado',
    ])
    expect(changes.find((item) => item.metadata.to_stage_type === 'lost')?.body).toBe(
      'Eligió otro taller',
    )
  })

  it('una actividad con fecha real de ayer sí; con fecha futura no', async () => {
    as('member')
    const yesterday = new Date(Date.now() - 86_400_000).toISOString()
    await createActivity(
      orgA,
      { kind: 'lead', id: leadId },
      { type: 'call', body: 'Llamada de ayer', occurred_at: yesterday },
    )
    const history = await listActivities(orgA, { kind: 'lead', id: leadId })
    // Se comparan instantes, no textos: Postgres omite los ceros finales (".780" → ".78").
    const saved = history.find((item) => item.body === 'Llamada de ayer')?.occurred_at
    expect(saved && new Date(saved).toISOString()).toBe(yesterday)
    const future = createActivity(
      orgA,
      { kind: 'lead', id: leadId },
      {
        type: 'note',
        body: 'Del futuro',
        occurred_at: new Date(Date.now() + 86_400_000).toISOString(),
      },
    )
    await expect(future).rejects.toMatchObject({
      code: 'P0001',
      message: 'La fecha de la actividad no puede estar en el futuro.',
    })
  })

  it('el responsable debe ser de tu equipo (verificado en la base)', async () => {
    as('member')
    const error = await updateLead(orgA, leadId, { owner_id: ownerBId }).catch((e: unknown) => e)
    expect(leadErrorMessage(error)).toBe(
      'La persona responsable ya no es parte de tu equipo. Elige a alguien más.',
    )
  })
})

describe('papelera y contactos con oportunidades activas', () => {
  let leadId = ''

  beforeAll(async () => {
    as('member')
    leadId = await createLead(orgA, pipeline.id, write('Para borrar'))
  })

  it('un member no puede mandarla a la papelera; un admin sí, y el owner la restaura', async () => {
    as('member')
    await expect(softDeleteLead(orgA, leadId)).rejects.toMatchObject({ code: '42501' })
    as('admin')
    await softDeleteLead(orgA, leadId)
    as('member')
    expect(await getLead(orgA, leadId)).toBeNull()
    as('admin')
    const trash = await listLeads({ organizationId: orgA, trash: true, pageSize: 100 })
    expect(trash.leads.map((lead) => lead.id)).toContain(leadId)
    as('owner')
    await restoreLead(orgA, leadId)
    as('member')
    expect((await getLead(orgA, leadId))?.deleted_at).toBeNull()
  })

  it('un contacto con oportunidades abiertas no se puede eliminar, y el mensaje explica por qué', async () => {
    as('admin')
    const error = await softDeleteContact(orgA, contactId).catch((e: unknown) => e)
    expect(error).toMatchObject({ code: 'P0001' })
    expect(toUserMessage(error)).toMatch(
      /^Este contacto tiene \d+ oportunidades abiertas\. Ciérralas \(como ganadas o perdidas\) o elimínalas antes de eliminar el contacto\.$/,
    )
  })

  it('cuando todas están cerradas o borradas, sí se puede', async () => {
    as('admin')
    const open = (await listContactLeads(orgA, contactId)).filter((lead) => lead.status === 'open')
    for (const lead of open) await moveLeadToStage(orgA, lead.id, stage('Perdido').id)
    await softDeleteContact(orgA, contactId)
    as('member')
    await expect(
      createLead(orgA, pipeline.id, write('Contacto en la papelera')),
    ).rejects.toMatchObject({
      code: 'P0001',
      message: 'El contacto elegido no existe o está en la papelera.',
    })
  })
})

describe('historial combinado en la ficha del contacto', () => {
  let timelineContact = ''
  let afinacion = ''
  let frenos = ''

  beforeAll(async () => {
    as('member')
    timelineContact = await createContact(
      orgA,
      toContactWrite({ ...emptyContactForm, firstName: `${PREFIX} Historial` }),
    )
    const forContact = (title: string) => write(title, { contact_id: timelineContact })
    afinacion = await createLead(orgA, pipeline.id, forContact('Afinación combinada'))
    frenos = await createLead(orgA, pipeline.id, forContact('Frenos combinados'))
    await createActivity(
      orgA,
      { kind: 'contact', id: timelineContact },
      { type: 'note', body: 'Nota del contacto' },
    )
    await createActivity(
      orgA,
      { kind: 'lead', id: afinacion },
      { type: 'call', body: 'Llamada de la afinación' },
    )
    await createActivity(
      orgA,
      { kind: 'lead', id: frenos },
      { type: 'note', body: 'Nota de los frenos' },
    )
    await moveLeadToStage(orgA, afinacion, stage('Contactado').id)
  })

  it('junta lo del contacto y lo de todas sus oportunidades, diciendo de cuál viene cada una', async () => {
    as('member')
    const timeline = await listActivities(orgA, { kind: 'contact', id: timelineContact })
    const summary = timeline
      .map((item) => [item.body ?? item.type, item.lead_id, item.lead_title])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    expect(summary).toEqual([
      ['Llamada de la afinación', afinacion, `${PREFIX} Afinación combinada`],
      ['Nota de los frenos', frenos, `${PREFIX} Frenos combinados`],
      ['Nota del contacto', null, null],
      ['stage_change', afinacion, `${PREFIX} Afinación combinada`],
    ])
    // Ordenado por fecha real, lo más reciente primero.
    const dates = timeline.map((item) => item.occurred_at)
    expect(dates).toEqual([...dates].sort().reverse())
    // La ficha de la oportunidad sigue mostrando solo lo suyo.
    const leadOnly = await listActivities(orgA, { kind: 'lead', id: frenos })
    expect(leadOnly.map((item) => item.body)).toEqual(['Nota de los frenos'])
  })

  it('otro negocio no ve nada aunque conozca el id del contacto', async () => {
    as('ownerB')
    expect(await listActivities(orgA, { kind: 'contact', id: timelineContact })).toEqual([])
  })

  it('lo de una oportunidad en la papelera sale de la línea para todos; al restaurarla vuelve', async () => {
    as('admin')
    await softDeleteLead(orgA, frenos)
    for (const who of ['member', 'admin'] as const) {
      as(who)
      const bodies = (await listActivities(orgA, { kind: 'contact', id: timelineContact })).map(
        (item) => item.body,
      )
      expect(bodies).not.toContain('Nota de los frenos')
      expect(bodies).toContain('Llamada de la afinación')
    }
    as('owner')
    await restoreLead(orgA, frenos)
    as('member')
    const bodies = (await listActivities(orgA, { kind: 'contact', id: timelineContact })).map(
      (item) => item.body,
    )
    expect(bodies).toContain('Nota de los frenos')
  })
})
