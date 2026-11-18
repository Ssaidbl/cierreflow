// Integración del módulo de tareas y de "Seguimientos pendientes" contra Supabase LOCAL: el código real de
// src/features/tasks/api.ts y src/features/follow-ups/api.ts, con la llave publicable y la sesión de cada
// usuario de la seed. Requiere `pnpm db:start`, `pnpm db:reset` (seed) y `pnpm env:local`.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { countPendingLeads, listPendingLeads } from '@/features/follow-ups/api'
import { createContact } from '@/features/contacts/api'
import { emptyContactForm, toContactWrite } from '@/features/contacts/schemas'
import { createLead, getDefaultPipeline, softDeleteLead, restoreLead } from '@/features/leads/api'
import { listTeamMembers } from '@/features/organizations/team'
import {
  countOverdueTasks,
  createTask,
  deleteTask,
  listOverdueTasks,
  listTargetTasks,
  listTasks,
  setTaskStatus,
  updateTask,
} from '@/features/tasks/api'
import { taskErrorMessage } from '@/features/tasks/errors'
import type { TaskWrite } from '@/features/tasks/schemas'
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
const PREFIX = `ITask ${RUN}`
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
let orgB = ''
let contactId = ''
let leadId = ''
let ids = { owner: '', admin: '', member: '', ownerB: '' }

const HOUR = 3_600_000
const write = (title: string, overrides: Partial<TaskWrite> = {}): TaskWrite => ({
  title: `${PREFIX} ${title}`,
  description: null,
  due_at: null,
  priority: 'normal',
  assignee_ids: [],
  ...overrides,
})
const titles = (tasks: { title: string }[]) =>
  tasks.map((task) => task.title).filter((title) => title.startsWith(PREFIX))

beforeAll(async () => {
  clients.owner = await signIn('owner.a@example.com')
  clients.admin = await signIn('admin.a@example.com')
  clients.member = await signIn('member.a@example.com')
  clients.ownerB = await signIn('owner.b@example.com')
  const a = await clients.member
    .from('organizations')
    .select('id')
    .eq('name', 'Taller Demo A')
    .single()
  const b = await clients.ownerB
    .from('organizations')
    .select('id')
    .eq('name', 'Taller Demo B')
    .single()
  if (a.error) throw new Error(a.error.message)
  if (b.error) throw new Error(b.error.message)
  orgA = a.data.id
  orgB = b.data.id

  as('member')
  const team = await listTeamMembers(orgA)
  const idOf = (email: string) => team.find((item) => item.email === email)?.userId ?? ''
  ids = {
    owner: idOf('owner.a@example.com'),
    admin: idOf('admin.a@example.com'),
    member: idOf('member.a@example.com'),
    ownerB: localSql(`select id from auth.users where email = 'owner.b@example.com';`),
  }
  contactId = await createContact(
    orgA,
    toContactWrite({ ...emptyContactForm, firstName: `${PREFIX} Rosa`, lastName: 'Demo' }),
  )
  const pipeline = await getDefaultPipeline(orgA)
  const stage = pipeline?.stages.find((item) => item.stage_type === 'open')
  if (!pipeline || !stage) throw new Error('La Org A no tiene embudo')
  leadId = await createLead(orgA, pipeline.id, {
    contact_id: contactId,
    stage_id: stage.id,
    title: `${PREFIX} Afinación`,
    value: 0,
    // Seguimiento vencido: debe salir en "Seguimientos pendientes".
    next_follow_up_at: new Date(Date.now() - 2 * HOUR).toISOString(),
    owner_id: ids.member,
    lost_reason: null,
  })
})

afterAll(() => {
  // Borrado físico de lo que creó esta corrida (solo base local).
  localSql(`
    delete from public.tasks where title like '${PREFIX}%';
    delete from public.leads where title like '${PREFIX}%';
    delete from public.contacts where first_name like '${PREFIX}%';`)
})

describe('crear tareas ligadas y asignarlas (RPC create_task)', () => {
  it('desde una oportunidad, con responsables, y se ve en la ficha de la oportunidad y del contacto', async () => {
    as('member')
    const id = await createTask(
      orgA,
      write('Enviar cotización', {
        due_at: new Date(Date.now() + HOUR).toISOString(),
        priority: 'high',
        assignee_ids: [ids.member, ids.admin],
      }),
      { kind: 'lead', id: leadId },
    )
    const ofLead = await listTargetTasks(orgA, { kind: 'lead', id: leadId })
    expect(ofLead.find((task) => task.id === id)).toMatchObject({
      lead_id: leadId,
      contact_id: null,
      related_contact_id: contactId,
      contact_name: `${PREFIX} Rosa Demo`,
      lead_title: `${PREFIX} Afinación`,
      priority: 'high',
      status: 'pending',
      created_by: ids.member,
    })
    expect(ofLead.find((task) => task.id === id)?.assignee_ids.toSorted()).toEqual(
      [ids.member, ids.admin].toSorted(),
    )
    // La ficha del contacto también muestra las tareas de sus oportunidades.
    const ofContact = await listTargetTasks(orgA, { kind: 'contact', id: contactId })
    expect(ofContact.map((task) => task.id)).toContain(id)
  })

  it('un responsable de otro negocio se rechaza y la tarea no queda a medias', async () => {
    as('member')
    const error = await createTask(orgA, write('Asignada a B', { assignee_ids: [ids.ownerB] }), {
      kind: 'contact',
      id: contactId,
    }).catch((caught: unknown) => caught)
    expect(taskErrorMessage(error)).toMatch(/ya no es parte de tu equipo/)
    const ofContact = await listTargetTasks(orgA, { kind: 'contact', id: contactId })
    expect(titles(ofContact)).not.toContain(`${PREFIX} Asignada a B`)
  })

  it('no se crea una tarea en otro negocio ni ligada a algo de otro negocio', async () => {
    as('member')
    await expect(createTask(orgB, write('En B'), null)).rejects.toMatchObject({ code: '42501' })
    as('ownerB')
    await expect(
      createTask(orgB, write('Con oportunidad de A'), { kind: 'lead', id: leadId }),
    ).rejects.toMatchObject({ code: '42501' })
  })
})

describe('vistas: Mis tareas, Vencidas, Próximas y Completadas', () => {
  let overdueId = ''
  let upcomingId = ''
  let laterId = ''
  let adminOnlyId = ''

  beforeAll(async () => {
    as('admin')
    overdueId = await createTask(
      orgA,
      write('Vencida de ayer', {
        due_at: new Date(Date.now() - 24 * HOUR).toISOString(),
        priority: 'low',
        assignee_ids: [ids.member],
      }),
      { kind: 'contact', id: contactId },
    )
    upcomingId = await createTask(
      orgA,
      write('Vence en 2 días', {
        due_at: new Date(Date.now() + 48 * HOUR).toISOString(),
        assignee_ids: [ids.member],
      }),
      null,
    )
    laterId = await createTask(
      orgA,
      write('Vence en 30 días', {
        due_at: new Date(Date.now() + 30 * 24 * HOUR).toISOString(),
        assignee_ids: [ids.member],
      }),
      null,
    )
    adminOnlyId = await createTask(
      orgA,
      write('Solo de admin', {
        due_at: new Date(Date.now() - HOUR).toISOString(),
        assignee_ids: [ids.admin],
      }),
      null,
    )
  })

  const list = (view: 'mias' | 'vencidas' | 'proximas' | 'completadas', extra = {}) =>
    listTasks({ organizationId: orgA, view, userId: ids.member, pageSize: 100, ...extra })

  it('Mis tareas: solo las pendientes asignadas a mí, las que vencen primero arriba y sin fecha al final', async () => {
    as('member')
    const { tasks } = await list('mias')
    const mine = tasks.filter((task) => task.title.startsWith(PREFIX))
    expect(mine.every((task) => task.assignee_ids.includes(ids.member))).toBe(true)
    expect(mine.map((task) => task.id)).not.toContain(adminOnlyId)
    const order = mine.map((task) => task.id)
    expect(order.indexOf(overdueId)).toBeLessThan(order.indexOf(upcomingId))
    expect(order.indexOf(upcomingId)).toBeLessThan(order.indexOf(laterId))
  })

  it('Vencidas: de todo el equipo; con filtros de responsable y prioridad', async () => {
    as('member')
    const all = await list('vencidas')
    expect(all.tasks.map((task) => task.id)).toEqual(
      expect.arrayContaining([overdueId, adminOnlyId]),
    )
    expect(all.tasks.map((task) => task.id)).not.toContain(upcomingId)
    const ofAdmin = await list('vencidas', { assigneeId: ids.admin })
    expect(ofAdmin.tasks.map((task) => task.id)).toContain(adminOnlyId)
    expect(ofAdmin.tasks.map((task) => task.id)).not.toContain(overdueId)
    const low = await list('vencidas', { priority: 'low' })
    expect(low.tasks.every((task) => task.priority === 'low')).toBe(true)
    expect(low.tasks.map((task) => task.id)).toContain(overdueId)
  })

  it('Próximas: de ahora al final del 7.º día (no las vencidas ni las de 30 días)', async () => {
    as('member')
    const { tasks } = await list('proximas')
    const found = tasks.map((task) => task.id)
    expect(found).toContain(upcomingId)
    expect(found).not.toContain(overdueId)
    expect(found).not.toContain(laterId)
  })

  it('"Sin responsable" encuentra las tareas sin asignar', async () => {
    as('member')
    const id = await createTask(
      orgA,
      write('Sin asignar', { due_at: new Date(Date.now() - HOUR).toISOString() }),
      null,
    )
    const none = await list('vencidas', { assigneeId: 'none' })
    expect(none.tasks.map((task) => task.id)).toContain(id)
    expect(none.tasks.every((task) => task.assignee_ids.length === 0)).toBe(true)
  })

  it('completar la saca de Mis tareas y de Vencidas y la pone en Completadas; reabrir la regresa', async () => {
    as('member')
    await setTaskStatus(orgA, overdueId, 'done')
    expect((await list('mias')).tasks.map((task) => task.id)).not.toContain(overdueId)
    expect((await list('vencidas')).tasks.map((task) => task.id)).not.toContain(overdueId)
    const done = await list('completadas')
    expect(done.tasks.find((task) => task.id === overdueId)).toMatchObject({
      status: 'done',
      completed_by: ids.member,
    })
    await setTaskStatus(orgA, overdueId, 'pending')
    expect((await list('vencidas')).tasks.map((task) => task.id)).toContain(overdueId)
  })

  it('editar (RPC update_task) cambia datos y responsables en una sola operación', async () => {
    as('member')
    await updateTask(
      upcomingId,
      write('Vence en 2 días (editada)', {
        due_at: new Date(Date.now() + 72 * HOUR).toISOString(),
        priority: 'high',
        description: 'Con detalles',
        assignee_ids: [ids.owner],
      }),
    )
    const { tasks } = await list('proximas', { assigneeId: ids.owner })
    expect(tasks.find((task) => task.id === upcomingId)).toMatchObject({
      title: `${PREFIX} Vence en 2 días (editada)`,
      priority: 'high',
      description: 'Con detalles',
      assignee_ids: [ids.owner],
    })
    expect((await list('mias')).tasks.map((task) => task.id)).not.toContain(upcomingId)
  })
})

describe('borrar según el rol', () => {
  it('un member no borra la tarea de otro; sí la suya; un admin borra cualquiera', async () => {
    as('admin')
    const ofAdmin = await createTask(orgA, write('Del admin'), null)
    as('member')
    const ofMember = await createTask(orgA, write('Del member'), null)
    const error = await deleteTask(orgA, ofAdmin).catch((caught: unknown) => caught)
    expect(taskErrorMessage(error)).toMatch(/solo puede eliminarla quien la creó/)
    await expect(deleteTask(orgA, ofMember)).resolves.toBeUndefined()
    as('admin')
    const another = await createTask(orgA, write('Otra del admin'), null)
    as('owner')
    await expect(deleteTask(orgA, another)).resolves.toBeUndefined()
    await expect(deleteTask(orgA, ofAdmin)).resolves.toBeUndefined()
  })
})

describe('Seguimientos pendientes', () => {
  it('junta las tareas vencidas y las oportunidades activas con seguimiento vencido o sin fecha', async () => {
    as('member')
    const now = new Date()
    const overdue = await listOverdueTasks(orgA, now)
    expect(overdue.tasks.every((task) => task.status === 'pending')).toBe(true)
    expect(overdue.tasks.every((task) => task.due_at !== null && new Date(task.due_at) < now)).toBe(
      true,
    )
    expect(overdue.total).toBe(await countOverdueTasks(orgA, now))

    const leads = await listPendingLeads(orgA, now)
    expect(leads.leads.map((lead) => lead.id)).toContain(leadId)
    expect(leads.total).toBe(await countPendingLeads(orgA, now))
    const ofMember = await listPendingLeads(orgA, now, ids.member)
    expect(ofMember.leads.map((lead) => lead.id)).toContain(leadId)
    const ofAdmin = await listPendingLeads(orgA, now, ids.admin)
    expect(ofAdmin.leads.map((lead) => lead.id)).not.toContain(leadId)
  })

  it('las tareas de una oportunidad en la papelera desaparecen de las listas y vuelven al restaurarla', async () => {
    as('member')
    const id = await createTask(
      orgA,
      write('De oportunidad borrada', {
        due_at: new Date(Date.now() - HOUR).toISOString(),
        assignee_ids: [ids.member],
      }),
      { kind: 'lead', id: leadId },
    )
    as('admin')
    await softDeleteLead(orgA, leadId)
    for (const name of ['member', 'admin'] as const) {
      as(name)
      const overdue = await listOverdueTasks(orgA, new Date())
      expect(overdue.tasks.map((task) => task.id)).not.toContain(id)
    }
    as('member')
    await expect(setTaskStatus(orgA, id, 'done')).rejects.toThrow(
      'Esta tarea ya no está disponible.',
    )
    as('admin')
    await restoreLead(orgA, leadId)
    as('member')
    expect((await listOverdueTasks(orgA, new Date())).tasks.map((task) => task.id)).toContain(id)
  })

  it('el dueño de B no ve nada de A', async () => {
    as('ownerB')
    expect(await countOverdueTasks(orgA)).toBe(0)
    expect(await countPendingLeads(orgA)).toBe(0)
    expect((await listTargetTasks(orgA, { kind: 'lead', id: leadId })).length).toBe(0)
  })
})
