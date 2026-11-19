// Integración de "Cómo empezar" contra Supabase LOCAL: el código real de src/features/onboarding/api.ts con
// sesiones de la seed. Cada paso se compara contra una consulta SQL independiente, y otro negocio no ve nada.
// Requiere `pnpm db:start`, `pnpm db:reset` (seed) y `pnpm env:local`.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { getOnboardingProgress } from '@/features/onboarding/api'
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

function as(name: 'ownerA' | 'adminA' | 'ownerB') {
  session.client = clients[name]
}

const orgId = (name: string) =>
  localSql(`select id from public.organizations where name = '${name}';`)

/** Lo mismo que la pantalla, calculado aparte con SQL (sin RLS). */
function expected(org: string) {
  const exists = (sql: string) => localSql(`select exists (${sql});`) === 't'
  return {
    contacts: exists(`select 1 from public.contacts where organization_id = '${org}'`),
    leads: exists(`select 1 from public.leads where organization_id = '${org}'`),
    boardMoves: exists(
      `select 1 from public.activities where organization_id = '${org}' and type = 'stage_change'`,
    ),
    tasks: exists(`select 1 from public.tasks where organization_id = '${org}'`),
    team:
      Number(
        localSql(
          `select count(*) from public.organization_members where organization_id = '${org}';`,
        ),
      ) > 1 ||
      exists(
        `select 1 from public.organization_invitations where organization_id = '${org}' and revoked_at is null`,
      ),
  }
}

let orgA = ''
let orgB = ''

beforeAll(async () => {
  clients.ownerA = await signIn('owner.a@example.com')
  clients.adminA = await signIn('admin.a@example.com')
  clients.ownerB = await signIn('owner.b@example.com')
  orgA = orgId('Taller Demo A')
  orgB = orgId('Taller Demo B')
})

describe('Cómo empezar con los datos reales del negocio', () => {
  it('Taller Demo A (owner): coincide con la base, y tiene los 5 pasos', async () => {
    as('ownerA')
    const progress = await getOnboardingProgress(orgA)
    expect(progress).toEqual(expected(orgA))
    expect(Object.values(progress).every(Boolean)).toBe(true)
  })

  it('el admin ve lo mismo que el owner', async () => {
    as('adminA')
    expect(await getOnboardingProgress(orgA)).toEqual(expected(orgA))
  })

  it('Taller Demo B: coincide con la base (su dueño trabaja solo, sin equipo)', async () => {
    as('ownerB')
    const progress = await getOnboardingProgress(orgB)
    expect(progress).toEqual(expected(orgB))
    expect(progress.team).toBe(false)
  })

  it('una invitación vigente cuenta como "invitar al equipo"; cancelada, no', async () => {
    const email = `onboarding.${Date.now()}@example.com`
    localSql(`
      insert into public.organization_invitations (organization_id, email, role, token_hash, invited_by)
      select '${orgB}', '${email}', 'member', md5(random()::text), user_id
      from public.organization_members where organization_id = '${orgB}' and role = 'owner';`)
    try {
      as('ownerB')
      expect((await getOnboardingProgress(orgB)).team).toBe(true)
      localSql(
        `update public.organization_invitations set revoked_at = now() where email = '${email}';`,
      )
      expect((await getOnboardingProgress(orgB)).team).toBe(false)
    } finally {
      localSql(`delete from public.organization_invitations where email = '${email}';`)
    }
  })

  it('otro negocio no ve nada del Taller Demo A (RLS): todo en falso', async () => {
    as('ownerB')
    expect(await getOnboardingProgress(orgA)).toEqual({
      contacts: false,
      leads: false,
      boardMoves: false,
      tasks: false,
      team: false,
    })
  })
})
