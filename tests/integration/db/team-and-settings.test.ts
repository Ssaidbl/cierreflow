// Integración de equipo y configuración contra Supabase LOCAL: el código real de src/features/team/api.ts y
// src/features/settings/api.ts, con la llave publicable y la sesión de cada usuario de la seed. La RLS, las
// RPC y los triggers deciden. Requiere `pnpm db:start`, `pnpm db:reset` (seed) y `pnpm env:local`.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { getDefaultPipeline } from '@/features/leads/api'
import {
  addStage,
  countLeadsByStage,
  deleteStage,
  getPlanUsage,
  listAuditEntries,
  renameStage,
  reorderStages,
} from '@/features/settings/api'
import { toAuditItems } from '@/features/settings/audit'
import {
  createInvitation,
  getMemberCapacity,
  hasFreeSeat,
  listPendingInvitations,
  removeMember,
} from '@/features/team/api'
import { errorCode, NotAvailableError, toUserMessage } from '@/lib/errors'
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

const sqlNumber = (sql: string) => Number(localSql(sql))

let orgA = ''
let orgB = ''
let ownerAId = ''

beforeAll(async () => {
  clients.owner = await signIn('owner.a@example.com')
  clients.admin = await signIn('admin.a@example.com')
  clients.member = await signIn('member.a@example.com')
  clients.ownerB = await signIn('owner.b@example.com')
  orgA = localSql(`select id from public.organizations where name = 'Taller Demo A'`)
  orgB = localSql(`select id from public.organizations where name = 'Taller Demo B'`)
  ownerAId = localSql(`select id from public.profiles where email = 'owner.a@example.com'`)
})

afterAll(() => {
  localSql(`delete from public.pipeline_stages where name like 'Integración ${RUN}%'`)
})

describe('equipo e invitaciones', () => {
  it('la Org A está llena (3 de 3): los lugares lo dicen y la base rechaza la invitación', async () => {
    as('admin')
    const capacity = await getMemberCapacity(orgA)
    expect(capacity).toEqual({ limit: 3, members: 3, pending: 0 })
    expect(hasFreeSeat(capacity)).toBe(false)
    const error: unknown = await createInvitation(orgA, {
      email: `integracion.${RUN}@example.com`,
      role: 'member',
    }).catch((caught: unknown) => caught)
    expect(toUserMessage(error)).toBe(
      'Tu plan permite hasta 3 miembros, contando las invitaciones pendientes.',
    )
  })

  it('un admin no invita como admin (lo rechaza la base)', async () => {
    as('admin')
    const error: unknown = await createInvitation(orgA, {
      email: `admin.${RUN}@example.com`,
      role: 'admin',
    }).catch((caught: unknown) => caught)
    // 42501: la interfaz muestra el mensaje genérico de permiso (nunca el texto técnico).
    expect(errorCode(error)).toBe('42501')
    expect(toUserMessage(error)).toBe('No tienes permiso para hacer esto.')
  })

  it('un member no ve invitaciones ni puede quitar a nadie', async () => {
    as('member')
    expect(await listPendingInvitations(orgA)).toEqual([])
    await expect(removeMember(orgA, ownerAId)).rejects.toBeInstanceOf(NotAvailableError)
    expect(
      sqlNumber(
        `select count(*) from public.organization_members where organization_id = '${orgA}'`,
      ),
    ).toBe(3)
  })

  it('owner_b no ve nada del equipo de la Org A', async () => {
    as('ownerB')
    expect(await listPendingInvitations(orgA)).toEqual([])
    await expect(removeMember(orgA, ownerAId)).rejects.toBeInstanceOf(NotAvailableError)
  })
})

describe('plan y uso', () => {
  it('cada conteo coincide con una consulta SQL independiente', async () => {
    as('owner')
    const usage = await getPlanUsage(orgA)
    expect(usage).not.toBeNull()
    expect(usage?.plan.maxMembers).toBe(3)
    expect(usage?.members).toBe(
      sqlNumber(
        `select count(*) from public.organization_members where organization_id = '${orgA}'`,
      ),
    )
    expect(usage?.contacts).toBe(
      sqlNumber(
        `select count(*) from public.contacts where organization_id = '${orgA}' and deleted_at is null`,
      ),
    )
    expect(usage?.activeLeads).toBe(
      sqlNumber(
        `select count(*) from public.leads where organization_id = '${orgA}' and deleted_at is null and status = 'open'`,
      ),
    )
    expect(usage?.pipelines).toBe(1)
  })

  it('un member no ve el plan (RLS)', async () => {
    as('member')
    expect(await getPlanUsage(orgA)).toBeNull()
  })
})

describe('editor del embudo y bitácora', () => {
  it('owner_b agrega, renombra, reordena y elimina una etapa; la bitácora lo registra', async () => {
    as('ownerB')
    const before = await getDefaultPipeline(orgB)
    if (!before) throw new Error('Org B sin embudo')
    const name = `Integración ${RUN}`
    const stageId = await addStage(before.id, name)

    let pipeline = await getDefaultPipeline(orgB)
    const names = pipeline?.stages.map((stage) => stage.name) ?? []
    expect(names.slice(-3)).toEqual([name, 'Ganado', 'Perdido'])

    await renameStage(orgB, stageId, `${name} B`)
    const open = (pipeline?.stages ?? []).filter((stage) => stage.stage_type === 'open')
    const newOrder = [stageId, ...open.map((stage) => stage.id).filter((id) => id !== stageId)]
    await reorderStages(before.id, newOrder)
    pipeline = await getDefaultPipeline(orgB)
    expect(pipeline?.stages[0]?.name).toBe(`${name} B`)

    const counts = await countLeadsByStage(orgB, [stageId])
    expect(counts[stageId]).toBe(0)
    await deleteStage(orgB, stageId)

    // Se devuelve el orden original.
    await reorderStages(
      before.id,
      before.stages.filter((stage) => stage.stage_type === 'open').map((stage) => stage.id),
    )
    pipeline = await getDefaultPipeline(orgB)
    expect(pipeline?.stages.map((stage) => stage.name)).toEqual(
      before.stages.map((stage) => stage.name),
    )

    const { rows } = await listAuditEntries({ organizationId: orgB, category: 'embudo', page: 1 })
    const texts = toAuditItems(rows).map((item) => item.text)
    expect(texts).toContain(`Agregó la etapa "${name}"`)
    expect(texts).toContain(`Renombró la etapa "${name}" a "${name} B"`)
    expect(texts).toContain(`Eliminó la etapa "${name} B"`)
    expect(texts).toContain('Cambió el orden de las etapas del embudo')
  })

  it('una etapa con oportunidades no se borra, con un mensaje claro', async () => {
    as('ownerB')
    const stageId = localSql(
      `select stage_id from public.leads where organization_id = '${orgB}' limit 1`,
    )
    const leads = sqlNumber(`select count(*) from public.leads where stage_id = '${stageId}'`)
    expect(leads).toBeGreaterThan(0)
    const error: unknown = await deleteStage(orgB, stageId).catch((caught: unknown) => caught)
    expect(toUserMessage(error)).toMatch(/^Esta etapa tiene \d+ oportunidad/)
  })

  it('un member no ve la bitácora ni edita el embudo', async () => {
    as('member')
    expect(
      (await listAuditEntries({ organizationId: orgA, category: 'todo', page: 1 })).total,
    ).toBe(0)
    const pipeline = await getDefaultPipeline(orgA)
    if (!pipeline) throw new Error('Org A sin embudo')
    const error: unknown = await addStage(pipeline.id, `Integración ${RUN} member`).catch(
      (caught: unknown) => caught,
    )
    expect(errorCode(error)).toBe('42501')
  })
})
