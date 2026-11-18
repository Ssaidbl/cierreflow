// Integración del módulo de contactos contra Supabase LOCAL: el código real de src/features/contacts/api.ts,
// con la llave publicable y la sesión de cada usuario de la seed. La RLS es la que decide.
// Requiere `pnpm db:start`, `pnpm db:reset` (seed) y `pnpm env:local`.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createActivity,
  deleteActivity,
  listActivities,
  updateActivity,
} from '@/features/activities/api'
import {
  createContact,
  findDuplicates,
  getContact,
  listContacts,
  restoreContact,
  softDeleteContact,
  updateContact,
} from '@/features/contacts/api'
import { contactErrorMessage } from '@/features/contacts/errors'
import { listTeamMembers } from '@/features/organizations/team'
import { NotAvailableError } from '@/lib/errors'
import { duplicateKeys, emptyContactForm, toContactWrite } from '@/features/contacts/schemas'
import { formatPhone } from '@/lib/phone'
import type { Database } from '@/types/database'

import { localSql } from '../../e2e/support/local-db'

type Client = SupabaseClient<Database>

// El módulo api.ts usa `supabase` de '@/lib/supabase'; aquí se sustituye por el cliente del usuario en turno.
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

const write = (first: string, overrides: Partial<typeof emptyContactForm> = {}) =>
  toContactWrite({ ...emptyContactForm, firstName: first, ...overrides })

let orgA = ''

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
})

afterAll(() => {
  // Borrado físico de lo que creó esta corrida (solo base local; la API no permite borrar contactos).
  localSql(`delete from public.contacts where first_name like 'ITest ${RUN}%';`)
})

describe('listado: búsqueda, filtros y paginación del lado del servidor', () => {
  it('member ve los contactos de su negocio, ordenados y paginados', async () => {
    as('member')
    const all = await listContacts({ organizationId: orgA, sort: 'nombre', pageSize: 100 })
    expect(all.total).toBeGreaterThanOrEqual(5)
    expect(all.contacts.every((contact) => contact.organization_id === orgA)).toBe(true)
    expect(all.contacts.every((contact) => contact.deleted_at === null)).toBe(true)
    const names = all.contacts.map((contact) => contact.display_name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')))

    const page1 = await listContacts({ organizationId: orgA, sort: 'nombre', pageSize: 2, page: 1 })
    const page2 = await listContacts({ organizationId: orgA, sort: 'nombre', pageSize: 2, page: 2 })
    expect(page1.contacts).toHaveLength(2)
    expect(page1.total).toBe(all.total)
    expect(page2.contacts.map((c) => c.id)).toEqual(all.contacts.slice(2, 4).map((c) => c.id))

    const beyond = await listContacts({ organizationId: orgA, pageSize: 25, page: 999 })
    expect(beyond.outOfRange).toBe(true)
  })

  it('busca por nombre sin acentos, por correo y por teléfono con espacios', async () => {
    as('member')
    const byName = await listContacts({ organizationId: orgA, search: 'jose demo' })
    expect(byName.contacts.map((c) => c.display_name)).toEqual(['José Demo Martínez'])
    const byEmail = await listContacts({ organizationId: orgA, search: 'LUCIA.DEMO@' })
    expect(byEmail.contacts.map((c) => c.email)).toEqual(['lucia.demo@example.com'])
    const byPhone = await listContacts({ organizationId: orgA, search: '55 1111 0004' })
    expect(byPhone.contacts.map((c) => c.display_name)).toEqual(['Sofía Demo Ruiz'])
    const byCompany = await listContacts({ organizationId: orgA, search: 'refaccionaria' })
    expect(byCompany.total).toBeGreaterThanOrEqual(1)
    const wildcard = await listContacts({ organizationId: orgA, search: '%' })
    expect(wildcard.total).toBe((await listContacts({ organizationId: orgA })).total)
  })

  it('filtra por origen y por responsable', async () => {
    as('member')
    const walkIn = await listContacts({ organizationId: orgA, source: 'walk_in' })
    expect(walkIn.total).toBeGreaterThanOrEqual(1)
    expect(walkIn.contacts.every((c) => c.source === 'walk_in')).toBe(true)
    const team = await listTeamMembers(orgA)
    const memberId = team.find((m) => m.email === 'member.a@example.com')?.userId ?? ''
    const mine = await listContacts({ organizationId: orgA, ownerId: memberId })
    expect(mine.contacts.every((c) => c.owner_id === memberId)).toBe(true)
    const withoutOwner = await listContacts({ organizationId: orgA, ownerId: 'none' })
    expect(withoutOwner.contacts.every((c) => c.owner_id === null)).toBe(true)
  })

  it('el owner de otro negocio no ve nada de la Org A, ni por id', async () => {
    as('member')
    const [someContact] = (await listContacts({ organizationId: orgA })).contacts
    as('ownerB')
    expect((await listContacts({ organizationId: orgA })).total).toBe(0)
    expect(await getContact(orgA, someContact?.id ?? '')).toBeNull()
    expect(await listTeamMembers(orgA)).toEqual([])
    await expect(createContact(orgA, write(`ITest ${RUN} intruso`))).rejects.toMatchObject({
      code: '42501',
    })
  })

  it('un id que no es uuid en la URL es "no encontrado"', async () => {
    as('member')
    expect(await getContact(orgA, 'no-es-un-id')).toBeNull()
  })
})

describe('crear, editar y duplicados', () => {
  const email = `it.${RUN}@example.com`
  const phone = `+5255${RUN.slice(-8).padStart(8, '0')}`
  let contactId = ''

  it('member crea y edita un contacto', async () => {
    as('member')
    contactId = await createContact(
      orgA,
      write(`ITest ${RUN} Uno`, { email, phone, source: 'event' }),
    )
    await updateContact(
      orgA,
      contactId,
      write(`ITest ${RUN} Uno`, { email, phone, companyName: 'Empresa ITest' }),
    )
    const saved = await getContact(orgA, contactId)
    expect(saved).toMatchObject({ company_name: 'Empresa ITest', email, phone, source: null })
  })

  it('avisa del duplicado antes de guardar (correo en mayúsculas, teléfono con espacios)', async () => {
    as('admin')
    // Lo que capturaría alguien: correo en mayúsculas y teléfono con espacios.
    const keys = duplicateKeys({ email: ` ${email.toUpperCase()} `, phone: formatPhone(phone) })
    expect(keys).toEqual({ email, phone })
    const matches = await findDuplicates(orgA, { ...keys, displayName: `itest ${RUN} uno` })
    expect(matches.map((m) => m.reason).sort()).toEqual(['email'])
    expect(matches[0]?.id).toBe(contactId)
    // Al editar el mismo contacto no se avisa de sí mismo.
    expect(await findDuplicates(orgA, { email, phone, displayName: null }, contactId)).toEqual([])
  })

  it('el índice único lo impide aunque se ignore el aviso', async () => {
    as('admin')
    const error: unknown = await createContact(
      orgA,
      write(`ITest ${RUN} Dos`, { email: email.toUpperCase() }),
    ).catch((e: unknown) => e)
    expect(contactErrorMessage(error)).toBe('Ya existe un contacto con ese correo en tu negocio.')
    const phoneError: unknown = await createContact(
      orgA,
      write(`ITest ${RUN} Tres`, { phone }),
    ).catch((e: unknown) => e)
    expect(contactErrorMessage(phoneError)).toBe(
      'Ya existe un contacto con ese teléfono en tu negocio.',
    )
  })

  it('member no puede borrar; admin borra; member deja de verlo; owner restaura', async () => {
    as('member')
    const memberError: unknown = await softDeleteContact(orgA, contactId).catch((e: unknown) => e)
    expect(contactErrorMessage(memberError)).toBe('No tienes permiso para hacer esto.')

    as('admin')
    await softDeleteContact(orgA, contactId)
    const trash = await listContacts({ organizationId: orgA, trash: true, search: `itest ${RUN}` })
    expect(trash.contacts.map((c) => c.id)).toEqual([contactId])

    as('member')
    expect(await getContact(orgA, contactId)).toBeNull()
    expect((await listContacts({ organizationId: orgA, trash: true })).total).toBe(0)
    await expect(restoreContact(orgA, contactId)).rejects.toBeInstanceOf(NotAvailableError)
    await expect(
      updateContact(orgA, contactId, write(`ITest ${RUN} editado`)),
    ).rejects.toBeInstanceOf(NotAvailableError)

    as('owner')
    await restoreContact(orgA, contactId)
    as('member')
    expect((await getContact(orgA, contactId))?.deleted_at).toBeNull()
  })
})

describe('notas e historial', () => {
  let contactId = ''

  beforeAll(async () => {
    as('member')
    contactId = await createContact(orgA, write(`ITest ${RUN} Historial`))
  })

  it('cada quien agrega; solo el autor edita; borran el autor, Owner o Admin', async () => {
    as('member')
    await createActivity(
      orgA,
      { kind: 'contact', id: contactId },
      { type: 'note', body: 'Nota de member' },
    )
    as('admin')
    await createActivity(orgA, { kind: 'contact', id: contactId }, { type: 'call', body: null })
    const activities = await listActivities(orgA, { kind: 'contact', id: contactId })
    expect(activities.map((a) => a.type).sort()).toEqual(['call', 'note'])
    const note = activities.find((a) => a.type === 'note')
    const call = activities.find((a) => a.type === 'call')
    expect(call?.body).toBeNull()

    await expect(
      updateActivity(orgA, note?.id ?? '', { type: 'note', body: 'Editada por admin' }),
    ).rejects.toBeInstanceOf(NotAvailableError)

    as('member')
    await updateActivity(orgA, note?.id ?? '', { type: 'note', body: 'Nota corregida' })
    await expect(deleteActivity(orgA, call?.id ?? '')).rejects.toBeInstanceOf(NotAvailableError)

    as('admin')
    await deleteActivity(orgA, note?.id ?? '')
    expect(
      (await listActivities(orgA, { kind: 'contact', id: contactId })).map((a) => a.type),
    ).toEqual(['call'])

    as('ownerB')
    expect(await listActivities(orgA, { kind: 'contact', id: contactId })).toEqual([])
    await expect(
      createActivity(orgA, { kind: 'contact', id: contactId }, { type: 'note', body: 'Intruso' }),
    ).rejects.toMatchObject({ code: '42501' })
  })
})
