// Aceptación de los Términos y condiciones contra Supabase LOCAL: el código real de src/features/legal/api.ts con
// sesiones reales de dos cuentas nuevas que todavía no los aceptan. Comprueba también que la versión del texto de
// la app (TERMS_VERSION) es la vigente en la base: si cambia el texto sin su migración, esta prueba falla.
// Requiere `pnpm db:start`, `pnpm db:reset` (seed) y `pnpm env:local`.
import { randomUUID } from 'node:crypto'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { acceptTerms, getTermsStatus } from '@/features/legal/api'
import { TERMS_VERSION } from '@/features/legal/terms-content'
import { toUserMessage } from '@/lib/errors'
import type { Database } from '@/types/database'

import { createConfirmedUser, deleteUser, localSql } from '../../e2e/support/local-db'

type Client = SupabaseClient<Database>

const session = vi.hoisted((): { client: unknown } => ({ client: null }))
vi.mock('@/lib/supabase', () => ({
  get supabase() {
    return session.client
  },
}))

const PASSWORD = 'Prueba-Terminos-2026'
const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
const UPDATED_MESSAGE =
  'Los términos se actualizaron. Vuelve a cargar la página para leer la versión vigente.'

function newClient(): Client {
  if (!URL_ || !KEY) throw new Error('Falta .env.local: ejecuta `pnpm env:local`.')
  return createClient<Database>(URL_, KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

async function signIn(email: string): Promise<Client> {
  const client = newClient()
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD })
  if (error) throw new Error(`No se pudo iniciar sesión como ${email}: ${error.message}`)
  return client
}

const tag = randomUUID().slice(0, 8)
const users = {
  a: { email: `terminos.a.${tag}@example.com`, id: '', client: null as Client | null },
  b: { email: `terminos.b.${tag}@example.com`, id: '', client: null as Client | null },
}

function as(name: 'a' | 'b'): Client {
  const client = users[name].client
  if (!client) throw new Error(`Sin sesión para ${name}`)
  session.client = client
  return client
}

const acceptancesOf = (userId: string) =>
  localSql(
    `select string_agg(terms_version, ',' order by terms_version) from public.terms_acceptances where user_id = '${userId}';`,
  )

beforeAll(async () => {
  users.a.id = createConfirmedUser(users.a.email, PASSWORD, 'Prueba Términos A', {
    acceptTerms: false,
  })
  users.b.id = createConfirmedUser(users.b.email, PASSWORD, 'Prueba Términos B', {
    acceptTerms: false,
  })
  users.a.client = await signIn(users.a.email)
  users.b.client = await signIn(users.b.email)
})

afterAll(() => {
  for (const user of Object.values(users)) if (user.id) deleteUser(user.id)
})

describe('Términos y condiciones', () => {
  it('la versión vigente de la base es la del texto de la app (TERMS_VERSION)', async () => {
    expect(localSql('select max(version) from public.terms_versions;')).toBe(TERMS_VERSION)
    as('a')
    const status = await getTermsStatus()
    expect(status.currentVersion).toBe(TERMS_VERSION)
    expect(status.summary.length).toBeGreaterThan(0)
    // Cuenta nueva: no ha aceptado nada.
    expect(status.acceptedAt).toBeNull()
    expect(status.previouslyAccepted).toBe(false)
  })

  it('aceptar registra la versión con fecha, y repetirlo no duplica', async () => {
    as('a')
    const acceptedAt = await acceptTerms(TERMS_VERSION)
    expect(Number.isNaN(Date.parse(acceptedAt))).toBe(false)
    expect(acceptancesOf(users.a.id)).toBe(TERMS_VERSION)

    const again = await acceptTerms(TERMS_VERSION)
    expect(Date.parse(again)).toBe(Date.parse(acceptedAt))
    expect(
      localSql(`select count(*) from public.terms_acceptances where user_id = '${users.a.id}';`),
    ).toBe('1')

    const status = await getTermsStatus()
    expect(status.acceptedAt).not.toBeNull()
    expect(Date.parse(status.acceptedAt ?? '')).toBe(Date.parse(acceptedAt))
    expect(status.previouslyAccepted).toBe(false)
  })

  it('una versión que ya no es la vigente se rechaza con el mensaje en español', async () => {
    as('b')
    const error: unknown = await acceptTerms('2026-01-01').then(
      () => null,
      (reason: unknown) => reason,
    )
    expect(error).toMatchObject({ code: '22023', message: UPDATED_MESSAGE })
    expect(toUserMessage(error)).toBe(UPDATED_MESSAGE)
    expect(acceptancesOf(users.b.id)).toBe('')
    expect((await getTermsStatus()).acceptedAt).toBeNull()
  })

  it('nadie ve ni registra la aceptación de otra persona', async () => {
    const b = as('b')
    await acceptTerms(TERMS_VERSION)

    // B solo ve la suya, aunque pida la de A.
    const own = await b.from('terms_acceptances').select('user_id, terms_version')
    expect(own.error).toBeNull()
    expect(own.data).toEqual([{ user_id: users.b.id, terms_version: TERMS_VERSION }])
    const other = await b.from('terms_acceptances').select('id').eq('user_id', users.a.id)
    expect(other.error).toBeNull()
    expect(other.data).toEqual([])

    // Tampoco puede registrar una a nombre de A (solo tiene permiso sobre la versión), ni editarla o borrarla.
    const forged = await b
      .from('terms_acceptances')
      .insert({ terms_version: TERMS_VERSION, user_id: users.a.id })
    expect(forged.error?.code).toBe('42501')
    const updated = await b
      .from('terms_acceptances')
      .update({ terms_version: TERMS_VERSION })
      .eq('user_id', users.b.id)
      .select()
    expect(updated.error).not.toBeNull()
    const deleted = await b.from('terms_acceptances').delete().eq('user_id', users.a.id).select()
    expect(deleted.error).not.toBeNull()
    expect(acceptancesOf(users.a.id)).toBe(TERMS_VERSION)
    expect(acceptancesOf(users.b.id)).toBe(TERMS_VERSION)
  })

  it('sin sesión no se consulta ni se acepta nada', async () => {
    const anon = newClient()
    const status = await anon.rpc('get_terms_status')
    expect(status.error).not.toBeNull()
    const accept = await anon.rpc('accept_terms', { p_version: TERMS_VERSION })
    expect(accept.error).not.toBeNull()
    const rows = await anon.from('terms_acceptances').select('id')
    expect(rows.data ?? []).toEqual([])
  })
})
