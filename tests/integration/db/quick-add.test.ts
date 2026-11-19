// "Agregar rápido" contra Supabase LOCAL: el código real de src/features/quick-add/{api,schemas}.ts y de
// findDuplicates, con la llave publicable y sesiones reales. Usa un negocio propio (createTenant, copia de
// "Taller Demo A") que se borra al terminar: la seed no se toca.
// Requiere `pnpm db:start`, `pnpm db:reset` (seed) y `pnpm env:local`.
import { randomUUID } from 'node:crypto'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { findDuplicates } from '@/features/contacts/api'
import { contactErrorMessage } from '@/features/contacts/errors'
import { quickAddLead } from '@/features/quick-add/api'
import { emptyQuickAdd, toQuickAddArgs, type QuickAddValues } from '@/features/quick-add/schemas'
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
const RUN = `${Date.now()}${Math.floor(Math.random() * 1000)}`
const sqlText = (value: string) => `'${value.replaceAll("'", "''")}'`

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

/** Teléfono de CDMX que no choca con los contactos del negocio de prueba. */
function uniquePhone(): { typed: string; e164: string } {
  const a = 1000 + Math.floor(Math.random() * 9000)
  const b = 1000 + Math.floor(Math.random() * 9000)
  return { typed: `55 ${a} ${b}`, e164: `+5255${a}${b}` }
}

const values = (overrides: Partial<QuickAddValues> = {}): QuickAddValues => ({
  ...emptyQuickAdd,
  name: 'Paty Prueba',
  phone: uniquePhone().typed,
  title: `QA ${RUN} Afinación`,
  ...overrides,
})

/** El error tal cual lo lanza supabase-js (para revisar el código y el mensaje). */
async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('Se esperaba un error')
}

let tenant: Tenant
let member: Client
let org = ''

beforeAll(async () => {
  tenant = createTenant()
  org = tenant.organizationId
  member = await signIn(tenant.member.email)
  session.client = member
})

afterAll(() => {
  tenant?.cleanup()
})

describe('quick_add_lead', () => {
  it('crea contacto y oportunidad: nombre partido, primera etapa, responsable y próximo seguimiento', async () => {
    session.client = member
    const phone = uniquePhone()
    const title = `QA ${RUN} Nuevo`
    const result = await quickAddLead(
      toQuickAddArgs(
        org,
        values({ name: ' Ana  María López ', phone: phone.typed, title, value: '12,500.50' }),
        randomUUID(),
      ),
    )
    expect(result.contactCreated).toBe(true)
    expect(
      localSql(`
        select first_name || '|' || last_name || '|' || display_name || '|' || phone || '|' || (owner_id = ${sqlText(tenant.member.id)})
        from public.contacts where id = ${sqlText(result.contactId)} and organization_id = ${sqlText(org)};`),
    ).toBe(`Ana|María López|Ana María López|${phone.e164}|true`)
    expect(
      localSql(`
        select s.name || '|' || l.value || '|' || (l.contact_id = ${sqlText(result.contactId)}) || '|' ||
               (l.owner_id = ${sqlText(tenant.member.id)}) || '|' ||
               to_char(l.next_follow_up_at at time zone st.timezone, 'HH24:MI') || '|' ||
               ((l.next_follow_up_at at time zone st.timezone)::date
                 - (now() at time zone st.timezone)::date = st.follow_up_default_days)
        from public.leads l
        join public.pipeline_stages s on s.id = l.stage_id
        join public.organization_settings st on st.organization_id = l.organization_id
        where l.id = ${sqlText(result.leadId)} and l.title = ${sqlText(title)};`),
    ).toBe('Nuevo|12500.50|true|true|10:00|true')
  })

  it('el mismo envío dos veces (en paralelo y después) devuelve lo mismo sin duplicar', async () => {
    session.client = member
    const phone = uniquePhone()
    const title = `QA ${RUN} Doble`
    const args = toQuickAddArgs(org, values({ phone: phone.typed, title }), randomUUID())
    const [first, second] = await Promise.all([quickAddLead(args), quickAddLead(args)])
    const third = await quickAddLead(args)
    expect(second).toEqual(first)
    expect(third).toEqual(first)
    expect(first.contactCreated).toBe(true)
    expect(
      localSql(
        `select count(*) from public.contacts where organization_id = ${sqlText(org)} and phone = ${sqlText(phone.e164)};`,
      ),
    ).toBe('1')
    expect(
      localSql(
        `select count(*) from public.leads where organization_id = ${sqlText(org)} and title = ${sqlText(title)};`,
      ),
    ).toBe('1')
  })

  it('el aviso de la interfaz encuentra al contacto por su teléfono, y se le agrega la oportunidad', async () => {
    session.client = member
    // Lucía Demo Hernández: +525511110001 (escrito como 55 1111 0001).
    const phone = toQuickAddArgs(org, values({ phone: '55 1111 0001' }), randomUUID()).p_phone
    const matches = await findDuplicates(org, { email: null, phone, displayName: null })
    expect(matches.map((match) => [match.display_name, match.reason])).toEqual([
      ['Lucía Demo Hernández', 'phone'],
    ])
    const lucia = matches[0]?.id ?? ''

    const before = localSql(
      `select count(*) from public.contacts where organization_id = ${sqlText(org)};`,
    )
    const title = `QA ${RUN} De Lucía`
    const result = await quickAddLead(
      toQuickAddArgs(
        org,
        values({ name: 'Lucy', phone: '55 1111 0001', title }),
        randomUUID(),
        lucia,
      ),
    )
    expect(result).toMatchObject({ contactId: lucia, contactCreated: false })
    expect(
      localSql(`select count(*) from public.contacts where organization_id = ${sqlText(org)};`),
    ).toBe(before)
    expect(
      localSql(
        `select contact_id from public.leads where organization_id = ${sqlText(org)} and title = ${sqlText(title)};`,
      ),
    ).toBe(lucia)
  })

  it('con un teléfono repetido y sin elegir al contacto no crea nada y el mensaje es claro', async () => {
    session.client = member
    const title = `QA ${RUN} Repetido`
    // Sofía Demo Ruiz: +525511110004.
    const error = await failure(
      quickAddLead(toQuickAddArgs(org, values({ phone: '55 1111 0004', title }), randomUUID())),
    )
    expect(contactErrorMessage(error)).toBe('Ya existe un contacto con ese teléfono en tu negocio.')
    expect(
      localSql(
        `select count(*) from public.leads where organization_id = ${sqlText(org)} and title = ${sqlText(title)};`,
      ),
    ).toBe('0')
  })

  it('los mensajes propios de la base llegan tal cual a la interfaz', async () => {
    session.client = member
    const base = toQuickAddArgs(org, values(), randomUUID())
    expect(
      contactErrorMessage(await failure(quickAddLead({ ...base, p_title: 'x'.repeat(151) }))),
    ).toBe('Escribe qué le interesa (hasta 150 caracteres).')
    expect(contactErrorMessage(await failure(quickAddLead({ ...base, p_phone: '123' })))).toBe(
      'Escribe un teléfono válido, por ejemplo 55 1234 5678.',
    )
    expect(contactErrorMessage(await failure(quickAddLead({ ...base, p_value: -1 })))).toBe(
      'El valor estimado no es válido.',
    )
    // Un contacto de otro negocio (Lucía de la seed, en "Taller Demo A") no se puede usar.
    const seedLucia = localSql(
      `select c.id from public.contacts c join public.organizations o on o.id = c.organization_id
       where o.name = 'Taller Demo A' and c.email = 'lucia.demo@example.com';`,
    )
    expect(
      contactErrorMessage(
        await failure(quickAddLead({ ...base, p_existing_contact_id: seedLucia })),
      ),
    ).toBe('El contacto elegido no existe o está en la papelera.')
    expect(
      localSql(
        `select count(*) from public.leads where organization_id = ${sqlText(org)} and title = ${sqlText(base.p_title)};`,
      ),
    ).toBe('0')
  })

  it('alguien de otro negocio no puede agregar en este', async () => {
    session.client = await signIn('owner.b@example.com')
    const title = `QA ${RUN} Ajeno`
    const error = await failure(quickAddLead(toQuickAddArgs(org, values({ title }), randomUUID())))
    expect(error).toMatchObject({ code: '42501', message: 'No tienes acceso a este negocio.' })
    expect(contactErrorMessage(error)).toBe('No tienes permiso para hacer esto.')
    expect(
      localSql(
        `select count(*) from public.leads where organization_id = ${sqlText(org)} and title = ${sqlText(title)};`,
      ),
    ).toBe('0')
  })
})
