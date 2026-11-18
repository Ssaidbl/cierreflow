// Integración del panel de Inicio contra Supabase LOCAL: el código real de src/features/dashboard/api.ts con
// sesiones de los usuarios de la seed. Cada métrica se compara contra una consulta SQL INDEPENDIENTE (escrita
// aparte, con `status` en vez de unir etapas, y los cortes de CDMX calculados de nuevo): diferencia 0.
// Requiere `pnpm db:start`, `pnpm db:reset` (seed) y `pnpm env:local`.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { getDashboardSummary, getPipelineValue, getRecentActivity } from '@/features/dashboard/api'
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

function as(name: 'owner' | 'member' | 'ownerB') {
  const client = clients[name]
  if (!client) throw new Error(`Sin sesión para ${name}`)
  session.client = client
}

function ownerClient(): Client {
  const client = clients.owner
  if (!client) throw new Error('Sin sesión del owner')
  return client
}

const num = (sql: string) => Number(localSql(sql))
const TZ = `'America/Mexico_City'`
// Cortes de periodo calculados aparte (no con la función que se prueba).
const BOUNDS = {
  this_month: [
    `date_trunc('month', now() at time zone ${TZ}) at time zone ${TZ}`,
    `(date_trunc('month', now() at time zone ${TZ}) + interval '1 month') at time zone ${TZ}`,
  ],
  last_month: [
    `(date_trunc('month', now() at time zone ${TZ}) - interval '1 month') at time zone ${TZ}`,
    `date_trunc('month', now() at time zone ${TZ}) at time zone ${TZ}`,
  ],
  last_90_days: [
    `(date_trunc('day', now() at time zone ${TZ}) - interval '89 days') at time zone ${TZ}`,
    `(date_trunc('day', now() at time zone ${TZ}) + interval '1 day') at time zone ${TZ}`,
  ],
} as const
type Period = keyof typeof BOUNDS

let orgA = ''
let orgB = ''
let contactId = ''
let quoteStage = ''
let wonStage = ''
let pipelineId = ''

function expected(org: string, period: Period) {
  const [from, to] = BOUNDS[period]
  const closed = (status: string) =>
    `from public.leads where organization_id = '${org}' and deleted_at is null and status = '${status}'
     and closed_at >= ${from} and closed_at < ${to}`
  const won = num(`select count(*) ${closed('won')}`)
  const lost = num(`select count(*) ${closed('lost')}`)
  return {
    totalContacts: num(
      `select count(*) from public.contacts where organization_id = '${org}' and deleted_at is null`,
    ),
    totalLeads: num(
      `select count(*) from public.leads where organization_id = '${org}' and deleted_at is null`,
    ),
    activeLeads: num(
      `select count(*) from public.leads where organization_id = '${org}' and deleted_at is null and status = 'open'`,
    ),
    pendingLeads: num(
      `select count(*) from public.leads where organization_id = '${org}' and deleted_at is null and status = 'open'
       and (next_follow_up_at is null or next_follow_up_at < now())`,
    ),
    overdueTasks: num(
      `select count(*) from public.tasks where organization_id = '${org}' and status = 'pending' and due_at < now()`,
    ),
    salesAmount: num(`select coalesce(sum(value), 0) ${closed('won')}`),
    salesCount: won,
    lostCount: lost,
    closeRate: won + lost === 0 ? null : Math.round((won / (won + lost)) * 10_000) / 10_000,
  }
}

beforeAll(async () => {
  clients.owner = await signIn('owner.a@example.com')
  clients.member = await signIn('member.a@example.com')
  clients.ownerB = await signIn('owner.b@example.com')
  orgA = localSql(`select id from public.organizations where name = 'Taller Demo A'`)
  orgB = localSql(`select id from public.organizations where name = 'Taller Demo B'`)
  pipelineId = localSql(
    `select id from public.pipelines where organization_id = '${orgA}' and is_default`,
  )
  quoteStage = localSql(
    `select id from public.pipeline_stages where pipeline_id = '${pipelineId}' and name = 'Cotización enviada'`,
  )
  wonStage = localSql(
    `select id from public.pipeline_stages where pipeline_id = '${pipelineId}' and stage_type = 'won'`,
  )
  contactId = localSql(
    `select id from public.contacts where organization_id = '${orgA}' and deleted_at is null order by created_at limit 1`,
  )
})

afterAll(() => {
  localSql(`delete from public.leads where title like 'Panel ${RUN}%'`)
})

describe('cada métrica del panel = una consulta SQL independiente (diferencia 0)', () => {
  for (const period of ['this_month', 'last_month', 'last_90_days'] as const) {
    it(`owner de la Org A, ${period}`, async () => {
      as('owner')
      const summary = await getDashboardSummary(orgA, period)
      const reference = expected(orgA, period)
      expect({
        totalContacts: summary.totalContacts,
        totalLeads: summary.totalLeads,
        activeLeads: summary.activeLeads,
        pendingLeads: summary.pendingLeads,
        overdueTasks: summary.overdueTasks,
        salesAmount: summary.salesAmount,
        salesCount: summary.salesCount,
        lostCount: summary.lostCount,
        closeRate: summary.closeRate,
      }).toEqual(reference)
      expect(new Date(summary.periodStart).getTime()).toBe(
        new Date(localSql(`select to_json(${BOUNDS[period][0]})#>>'{}'`)).getTime(),
      )
    })
  }

  it('el valor del embudo activo por etapa coincide con SQL', async () => {
    as('member')
    const stages = await getPipelineValue(orgA)
    const reference = localSql(`
      select string_agg(s.name || '=' || coalesce((
        select count(*) || ':' || coalesce(sum(l.value), 0)::numeric(14,2)
        from public.leads l where l.stage_id = s.id and l.deleted_at is null and l.status = 'open'), '0:0.00'),
        ',' order by s.position)
      from public.pipeline_stages s where s.pipeline_id = '${pipelineId}' and s.stage_type = 'open'`)
    expect(
      stages
        .map((stage) => `${stage.name}=${stage.leadCount}:${stage.totalValue.toFixed(2)}`)
        .join(','),
    ).toBe(reference)
  })

  it('la actividad reciente son las últimas del negocio, en orden', async () => {
    as('owner')
    const items = await getRecentActivity(orgA, 5)
    const reference = localSql(
      `select string_agg(id::text, ',' order by occurred_at desc, created_at desc) from (
         select id, occurred_at, created_at from public.activities where organization_id = '${orgA}'
         order by occurred_at desc, created_at desc limit 5) t`,
    )
    expect(items.map((item) => item.id).join(',')).toBe(reference)
  })
})

describe('una cotización no es venta; ganarla sí', () => {
  it('crear en "Cotización enviada" no cambia las ventas; pasarla a Ganado suma su valor', async () => {
    as('owner')
    const before = await getDashboardSummary(orgA, 'this_month')
    const { data, error } = await ownerClient()
      .from('leads')
      .insert({
        organization_id: orgA,
        contact_id: contactId,
        pipeline_id: pipelineId,
        stage_id: quoteStage,
        title: `Panel ${RUN} cotización`,
        value: 4321.5,
      })
      .select('id')
      .single()
    if (error) throw error

    const quoted = await getDashboardSummary(orgA, 'this_month')
    expect(quoted.salesAmount).toBe(before.salesAmount)
    expect(quoted.salesCount).toBe(before.salesCount)
    expect(quoted.activeLeads).toBe(before.activeLeads + 1)

    const moved = await ownerClient().from('leads').update({ stage_id: wonStage }).eq('id', data.id)
    if (moved.error) throw moved.error
    const won = await getDashboardSummary(orgA, 'this_month')
    expect(won.salesAmount).toBeCloseTo(before.salesAmount + 4321.5, 2)
    expect(won.salesCount).toBe(before.salesCount + 1)
    expect(won.activeLeads).toBe(before.activeLeads)
    expect(won).toMatchObject(expected(orgA, 'this_month'))
  })
})

describe('aislamiento', () => {
  it('owner_b no obtiene nada de la Org A (42501), y en la B solo ve lo suyo', async () => {
    as('ownerB')
    for (const call of [
      () => getDashboardSummary(orgA, 'this_month'),
      () => getPipelineValue(orgA),
      () => getRecentActivity(orgA, 5),
    ]) {
      const error: unknown = await call().catch((caught: unknown) => caught)
      expect(errorCode(error)).toBe('42501')
    }
    const summary = await getDashboardSummary(orgB, 'last_90_days')
    expect(summary).toMatchObject(expected(orgB, 'last_90_days'))
  })
})
