// Apoyo de las pruebas del cobro con CoDi: negocios de prueba propios en Supabase LOCAL (no tocan la seed) y
// avisos firmados como los firmaría pey (Standard Webhooks), con el secreto de prueba de vitest.config.ts.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env } from 'cloudflare:workers'

import type { Database } from '../../../../src/types/database'
import type { AppEnv } from '../../../../worker/types'

type Client = SupabaseClient<Database>

export const testEnv = env as AppEnv['Bindings']

const URL = import.meta.env.VITE_SUPABASE_URL as string
const PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string
const OPTIONS = { auth: { persistSession: false, autoRefreshToken: false } }
const PASSWORD = 'CierreFlow-Prueba-2026'

export function admin(): Client {
  if (!testEnv.SUPABASE_SECRET_KEY || !URL.includes('127.0.0.1')) {
    throw new Error(
      'Estas pruebas necesitan Supabase LOCAL encendido (`pnpm db:start` y `pnpm env:local`).',
    )
  }
  return createClient<Database>(URL, testEnv.SUPABASE_SECRET_KEY, OPTIONS)
}

export type TestTenant = {
  organizationId: string
  userId: string
  jwt: string
  client: Client
  leadId: string
  /** Etapa inicial de la oportunidad y la etapa «Autorizado» del embudo de taller. */
  firstStageId: string
  authorizedStageId: string
  cleanup: () => Promise<void>
}

function must<T>(
  result: { data: T; error: { message: string } | null },
  what: string,
): NonNullable<T> {
  if (result.error || result.data === null || result.data === undefined) {
    throw new Error(`${what}: ${result.error?.message ?? 'sin datos'}`)
  }
  return result.data
}

/** Cuenta, negocio de taller (con etapa «Autorizado»), un contacto con celular de prueba y una oportunidad de $1,000. */
export async function createTestTenant(label: string): Promise<TestTenant> {
  const service = admin()
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6)}`
  const email = `worker.${label}.${tag}@example.com`
  const created = await service.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: `Prueba Worker ${label}` },
  })
  if (created.error) throw new Error(`crear usuario: ${created.error.message}`)
  const userId = created.data.user.id

  const client = createClient<Database>(URL, PUBLISHABLE_KEY, OPTIONS)
  const signedIn = await client.auth.signInWithPassword({ email, password: PASSWORD })
  if (signedIn.error) throw new Error(`iniciar sesión: ${signedIn.error.message}`)
  const jwt = signedIn.data.session.access_token

  const organizationId = must(
    await client.rpc('create_organization', {
      p_name: `Taller Worker ${tag}`,
      p_sector: 'auto_repair',
    }),
    'crear negocio',
  )
  const stages = must(
    await client
      .from('pipeline_stages')
      .select('id, name, position, pipeline_id')
      .eq('organization_id', organizationId)
      .order('position'),
    'etapas',
  )
  const first = stages[0]
  const authorized = stages.find((stage) => stage.name === 'Autorizado')
  if (!first || !authorized) throw new Error('El embudo de taller no tiene la etapa «Autorizado».')

  const contact = must(
    await client
      .from('contacts')
      .insert({
        organization_id: organizationId,
        first_name: 'Cliente Demo',
        phone: '+525511110001',
      })
      .select('id')
      .single(),
    'contacto',
  )
  const lead = must(
    await client
      .from('leads')
      .insert({
        organization_id: organizationId,
        contact_id: contact.id,
        pipeline_id: first.pipeline_id,
        stage_id: first.id,
        title: 'Hojalatería y pintura (demo)',
        value: 1000,
      })
      .select('id')
      .single(),
    'oportunidad',
  )

  return {
    organizationId,
    userId,
    jwt,
    client,
    leadId: lead.id,
    firstStageId: first.id,
    authorizedStageId: authorized.id,
    cleanup: async () => {
      await service.from('organizations').delete().eq('id', organizationId)
      await service.auth.admin.deleteUser(userId)
    },
  }
}

/** Borrador creado por la persona, con su sesión (RLS), como lo hace la interfaz. */
export async function createDraft(
  tenant: TestTenant,
  method: 'push' | 'qr',
  amount: number,
): Promise<string> {
  const draft = must(
    await tenant.client
      .from('payment_requests')
      .insert({ organization_id: tenant.organizationId, lead_id: tenant.leadId, method, amount })
      .select('id')
      .single(),
    'borrador',
  )
  return draft.id
}

/** Deja la solicitud como si el Worker ya la hubiera enviado a pey. */
export async function markSent(requestId: string): Promise<void> {
  const { error } = await admin()
    .from('payment_requests')
    .update({
      status: 'pending',
      sent_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      provider_reference: `TXN-${requestId.slice(0, 8)}`,
    })
    .eq('id', requestId)
  if (error) throw new Error(`marcar enviada: ${error.message}`)
}

export async function sign(
  secret: string,
  id: string,
  timestamp: number,
  body: string,
): Promise<string> {
  const keyBytes = Uint8Array.from(atob(secret.replace(/^whsec_/, '')), (char) =>
    char.charCodeAt(0),
  )
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${id}.${timestamp}.${body}`),
  )
  return `v1,${btoa(String.fromCharCode(...new Uint8Array(mac)))}`
}

/** Aviso de pago con la forma del ejemplo de docs.pey.mx (datos bancarios ficticios incluidos). */
export function paymentEvent(overrides: {
  requestId: string
  organizationId: string
  amount: number
  transactionId: string
  type?: string
}): string {
  return JSON.stringify({
    amount: overrides.amount,
    apiKeyId: '01M3QMMR6X9CBVDY1SF3G8QWNW',
    concept: 'Anticipo Hojalateria y pintura demo',
    datePaid: Math.floor(Date.now() / 1000) - 2,
    metadata: {
      clabe: '000000000000000000',
      bankCode: 40012,
      accountType: 40,
      description: 'Anticipo Hojalateria y pintura demo',
      trackingKey: '0192191042',
      externalMetadata: {
        payment_request_id: overrides.requestId,
        organization_id: overrides.organizationId,
      },
    },
    numRef: '0',
    transactionId: overrides.transactionId,
    type: overrides.type ?? 'codi.pn.payment_received',
  })
}

export async function signedHeaders(
  body: string,
  {
    id = `msg_${crypto.randomUUID()}`,
    ageSeconds = 0,
    secret = testEnv.PEY_WEBHOOK_SECRET ?? '',
  } = {},
): Promise<Record<string, string>> {
  const timestamp = Math.floor(Date.now() / 1000) - ageSeconds
  return {
    'content-type': 'application/json',
    'webhook-id': id,
    'webhook-timestamp': String(timestamp),
    'webhook-signature': await sign(secret, id, timestamp, body),
  }
}

export async function leadState(tenant: TestTenant, requestId: string) {
  const service = admin()
  const [request, payments, activities, lead, events] = await Promise.all([
    service
      .from('payment_requests')
      .select('status, provider_reference, qr_image, failure_code')
      .eq('id', requestId)
      .single(),
    service.from('payments').select('id, amount').eq('payment_request_id', requestId),
    service.from('activities').select('type').eq('lead_id', tenant.leadId),
    service.from('leads').select('stage_id, status').eq('id', tenant.leadId).single(),
    service.from('payment_webhook_events').select('status').eq('payment_request_id', requestId),
  ])
  return {
    request: request.data,
    payments: payments.data ?? [],
    paymentActivities: (activities.data ?? []).filter((item) => item.type === 'payment').length,
    stageChanges: (activities.data ?? []).filter((item) => item.type === 'stage_change').length,
    lead: lead.data,
    events: events.data ?? [],
  }
}
