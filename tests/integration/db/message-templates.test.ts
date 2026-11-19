// Integración de las plantillas de mensaje (Configuración → Mensajes) contra Supabase LOCAL: el código real de
// src/features/message-templates/api.ts con la llave publicable y la sesión de cada persona. La RLS, el índice
// único del nombre, el límite de 50 y la bitácora los decide la base. Usa un negocio propio (createTenant), que
// se borra al terminar con todo lo suyo: la seed no se toca. Requiere `pnpm db:start` y `pnpm env:local`.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createMessageTemplate,
  deleteMessageTemplate,
  listMessageTemplates,
  updateMessageTemplate,
} from '@/features/message-templates/api'
import {
  isDuplicateTemplateNameError,
  messageTemplateErrorMessage,
} from '@/features/message-templates/errors'
import { listAuditEntries } from '@/features/settings/api'
import { toAuditItems } from '@/features/settings/audit'
import { errorCode, NotAvailableError } from '@/lib/errors'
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
const clients: Record<string, Client> = {}
let tenant: Tenant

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

function as(name: 'owner' | 'admin' | 'member' | 'ownerB') {
  const client = clients[name]
  if (!client) throw new Error(`Sin sesión para ${name}`)
  session.client = client
}

const literal = (value: string) => `'${value.replaceAll("'", "''")}'`

beforeAll(async () => {
  tenant = createTenant()
  clients.owner = await signIn(tenant.owner.email)
  clients.admin = await signIn(tenant.admin.email)
  clients.member = await signIn(tenant.member.email)
  clients.ownerB = await signIn('owner.b@example.com')
}, 30_000)

afterAll(() => {
  tenant.cleanup()
})

describe('plantillas de mensaje', () => {
  let templateId = ''

  it('un negocio nuevo trae las 5 plantillas del giro general, en orden', async () => {
    as('member')
    const templates = await listMessageTemplates(tenant.organizationId)
    expect(templates.map((template) => template.name)).toEqual([
      'Primer contacto',
      'Seguimiento de cotización',
      'Recordatorio de cita',
      'Reactivar cliente',
      'Agradecimiento',
    ])
  })

  it('el owner crea una; queda al final, sin clave de giro y con su nombre en la bitácora', async () => {
    as('owner')
    const created = await createMessageTemplate(tenant.organizationId, {
      name: 'Confirmar visita',
      body: 'Hola {nombre}, ¿te confirmo la visita de {servicio}?',
    })
    templateId = created.id
    expect(created).toMatchObject({
      name: 'Confirmar visita',
      template_key: null,
      sort_order: 100,
    })
    expect(
      localSql(
        `select created_by from public.message_templates where id = ${literal(templateId)};`,
      ),
    ).toBe(tenant.owner.id)
    const names = (await listMessageTemplates(tenant.organizationId)).map((t) => t.name)
    expect(names.at(-1)).toBe('Confirmar visita')

    const audit = await listAuditEntries({
      organizationId: tenant.organizationId,
      category: 'negocio',
      page: 1,
    })
    const insert = audit.rows.find(
      (entry) => entry.table_name === 'message_templates' && entry.record_id === templateId,
    )
    // El texto del mensaje no se copia a la bitácora (solo que existía).
    expect(insert?.changes.body).toBe(true)
    expect(toAuditItems(insert ? [insert] : []).map((item) => item.text)).toEqual([
      'Creó la plantilla de mensaje "Confirmar visita"',
    ])
  })

  it('un nombre repetido (sin importar mayúsculas) lo rechaza el índice único', async () => {
    as('admin')
    const error: unknown = await createMessageTemplate(tenant.organizationId, {
      name: 'CONFIRMAR VISITA',
      body: 'Otro texto',
    }).catch((caught: unknown) => caught)
    expect(errorCode(error)).toBe('23505')
    expect(isDuplicateTemplateNameError(error)).toBe(true)
    expect(messageTemplateErrorMessage(error)).toBe('Ya hay una plantilla con ese nombre.')
  })

  it('el admin la edita y la bitácora cuenta el cambio de nombre', async () => {
    as('admin')
    await updateMessageTemplate(tenant.organizationId, templateId, {
      name: 'Confirmar cita de servicio',
      body: 'Hola {nombre}, soy {responsable}. ¿Te confirmo la cita?',
    })
    const updated = (await listMessageTemplates(tenant.organizationId)).find(
      (template) => template.id === templateId,
    )
    expect(updated?.body).toBe('Hola {nombre}, soy {responsable}. ¿Te confirmo la cita?')
    const audit = await listAuditEntries({
      organizationId: tenant.organizationId,
      category: 'todo',
      page: 1,
    })
    const texts = toAuditItems(audit.rows.filter((entry) => entry.record_id === templateId)).map(
      (item) => item.text,
    )
    expect(texts).toContain(
      'Cambió el nombre de la plantilla "Confirmar visita" a "Confirmar cita de servicio"',
    )
  })

  it('un member las usa pero no las crea, edita ni borra', async () => {
    as('member')
    expect((await listMessageTemplates(tenant.organizationId)).length).toBe(6)
    const created: unknown = await createMessageTemplate(tenant.organizationId, {
      name: 'De un member',
      body: 'Hola',
    }).catch((caught: unknown) => caught)
    expect(errorCode(created)).toBe('42501')
    await expect(
      updateMessageTemplate(tenant.organizationId, templateId, { name: 'X', body: 'Y' }),
    ).rejects.toBeInstanceOf(NotAvailableError)
    await expect(deleteMessageTemplate(tenant.organizationId, templateId)).rejects.toBeInstanceOf(
      NotAvailableError,
    )
  })

  it('otro negocio no las ve ni las cambia', async () => {
    as('ownerB')
    expect(await listMessageTemplates(tenant.organizationId)).toEqual([])
    await expect(
      updateMessageTemplate(tenant.organizationId, templateId, { name: 'X', body: 'Y' }),
    ).rejects.toBeInstanceOf(NotAvailableError)
    await expect(deleteMessageTemplate(tenant.organizationId, templateId)).rejects.toBeInstanceOf(
      NotAvailableError,
    )
    expect(
      localSql(`select name from public.message_templates where id = ${literal(templateId)};`),
    ).toBe('Confirmar cita de servicio')
  })

  it('máximo 50 por negocio: el mensaje de la base llega tal cual', async () => {
    localSql(`
      insert into public.message_templates (organization_id, name, body, created_by)
      select ${literal(tenant.organizationId)}, 'Relleno ' || n, 'Texto de prueba', ${literal(tenant.owner.id)}
      from generate_series(1, 44) as n;
    `)
    as('owner')
    const error: unknown = await createMessageTemplate(tenant.organizationId, {
      name: 'La número 51',
      body: 'Hola',
    }).catch((caught: unknown) => caught)
    expect(errorCode(error)).toBe('P0001')
    expect(messageTemplateErrorMessage(error)).toBe('Puedes tener hasta 50 plantillas de mensaje.')
    localSql(
      `delete from public.message_templates where organization_id = ${literal(tenant.organizationId)} and name like 'Relleno %';`,
    )
  })

  it('el owner la elimina; eliminarla otra vez dice que ya no existe', async () => {
    as('owner')
    await deleteMessageTemplate(tenant.organizationId, templateId)
    await expect(deleteMessageTemplate(tenant.organizationId, templateId)).rejects.toBeInstanceOf(
      NotAvailableError,
    )
    const audit = await listAuditEntries({
      organizationId: tenant.organizationId,
      category: 'negocio',
      page: 1,
    })
    expect(
      toAuditItems(audit.rows.filter((entry) => entry.action === 'delete')).map(
        (item) => item.text,
      ),
    ).toContain('Eliminó la plantilla "Confirmar cita de servicio"')
  })
})
