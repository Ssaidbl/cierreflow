import { Hono } from 'hono'

import {
  createPeyClient,
  peyBaseUrl,
  PeyError,
  peyConcept,
  peyPhoneNumber,
} from '../integrations/pey'
import { logEvent } from '../services/log'
import { serviceClient, userClient } from '../services/supabase'
import type { Database } from '../../src/types/database'
import type { AppEnv } from '../types'

// Cobro del anticipo con CoDi (docs/API.md §2.1, docs/INTEGRATIONS.md §2.7). Rutas bajo
// /api/v1/organizations/:orgId, siempre con el JWT de Supabase de la persona.
//
//   GET  …/payments/config                 ¿se puede cobrar aquí y hasta cuánto?
//   POST …/payment-requests/:id/send       envía a pey un borrador que la persona preparó
//
// El navegador nunca manda monto, teléfono ni estado: solo el id del borrador. Todo lo demás lo lee el Worker de
// la base con el JWT de la persona (RLS = membresía). La llave secreta se usa solo después de eso.

/** Vigencia que se le pide a pey para el cobro, en segundos (su mínimo es 360). */
const EXPIRATION_SECONDS = 600
const DEFAULT_MAX_AMOUNT = 0.01
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Env = AppEnv['Bindings']
type Unavailable = 'not_configured' | 'paused' | 'not_enabled'

const UNAVAILABLE_MESSAGES: Record<Unavailable, string> = {
  not_configured: 'Los cobros con CoDi todavía no están configurados.',
  paused: 'Los cobros con CoDi están en pausa por el momento.',
  not_enabled: 'Los cobros con CoDi todavía no están activos para este negocio.',
}

function maxAmount(env: Env): number {
  const value = Number(env.PEY_MAX_AMOUNT_MXN)
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_MAX_AMOUNT
}

/**
 * Por qué no se puede cobrar, o null si sí. `not_enabled`: mientras no exista la cuenta bancaria por negocio,
 * pey deposita en la cuenta ligada a la API key, así que solo cobran los negocios listados a mano
 * (PEY_ALLOWED_ORG_IDS). Sin lista, ninguno: nadie cobra por accidente a la cuenta de otro.
 */
function unavailable(env: Env, organizationId: string): Unavailable | null {
  if (!env.PEY_API_KEY || !env.PEY_WEBHOOK_SECRET || !env.SUPABASE_SECRET_KEY)
    return 'not_configured'
  if (env.PEY_CHARGES_ENABLED !== 'true') return 'paused'
  const allowed = (env.PEY_ALLOWED_ORG_IDS ?? '').split(',').map((id) => id.trim().toLowerCase())
  // "*" (todos) solo vale con el doble local de pey de las pruebas: con el API real nunca hay comodín.
  const everyone =
    allowed.includes('*') && peyBaseUrl(env.PEY_API_BASE_URL) !== peyBaseUrl(undefined)
  return everyone || allowed.includes(organizationId.toLowerCase()) ? null : 'not_enabled'
}

type Variables = { jwt: string; userId: string }

export const payments = new Hono<AppEnv & { Variables: Variables }>()

// JWT de Supabase (firma y vigencia con getClaims) y membresía en el negocio de la URL, consultada con ese mismo
// JWT: si la RLS no devuelve la fila, no es miembro. Nunca se confía en user_metadata.
payments.use('/:orgId/*', async (c, next) => {
  const jwt = /^Bearer (.+)$/.exec(c.req.header('authorization') ?? '')?.[1]
  const orgId = c.req.param('orgId')
  if (!jwt) return c.json({ error: 'unauthorized', message: 'Inicia sesión para continuar.' }, 401)

  const supabase = userClient(jwt)
  // getClaims lanza con un token mal formado (no solo devuelve error): cualquier fallo es un 401.
  const claims = await supabase.auth
    .getClaims(jwt)
    .then((result) => (result.error ? null : result.data?.claims))
    .catch(() => null)
  if (!claims?.sub || claims.aud !== 'authenticated') {
    return c.json(
      { error: 'unauthorized', message: 'Tu sesión venció. Vuelve a iniciar sesión.' },
      401,
    )
  }
  const member = UUID.test(orgId)
    ? await supabase
        .from('organization_members')
        .select('role')
        .eq('organization_id', orgId)
        .eq('user_id', claims.sub)
        .maybeSingle()
    : null
  if (member?.error) throw new Error(`membership: ${member.error.code}`)
  if (!member?.data) {
    return c.json({ error: 'forbidden', message: 'No tienes acceso a este negocio.' }, 403)
  }
  c.set('jwt', jwt)
  c.set('userId', claims.sub)
  await next()
})

payments.get('/:orgId/payments/config', (c) => {
  const reason = unavailable(c.env, c.req.param('orgId'))
  return c.json({ available: reason === null, reason, maxAmount: maxAmount(c.env) })
})

payments.post('/:orgId/payment-requests/:id/send', async (c) => {
  const orgId = c.req.param('orgId')
  const id = c.req.param('id')
  const notFound = () =>
    c.json({ error: 'not_found', message: 'No encontramos ese cobro. Prepáralo de nuevo.' }, 404)
  if (!UUID.test(id)) return notFound()

  const reason = unavailable(c.env, orgId)
  const service = serviceClient(c.env)
  if (reason || !service || !c.env.PEY_API_KEY) {
    return c.json(
      {
        error: 'payments_unavailable',
        reason,
        message: UNAVAILABLE_MESSAGES[reason ?? 'not_configured'],
      },
      503,
    )
  }

  // Con la sesión de la persona: solo ve la solicitud si es de su negocio y la oportunidad no está oculta para ella.
  const supabase = userClient(c.get('jwt'))
  const request = await supabase
    .from('payment_requests')
    .select('id, status, method, amount, lead_id')
    .eq('organization_id', orgId)
    .eq('id', id)
    .maybeSingle()
  if (request.error) throw new Error(`payment_request: ${request.error.code}`)
  if (!request.data) return notFound()
  // Repetir el envío (doble clic, reintento de red) no manda otro cobro: responde el estado actual.
  if (request.data.status !== 'draft') return c.json({ id, status: request.data.status })

  const { method, amount, lead_id: leadId } = request.data
  const limit = maxAmount(c.env)
  if (amount > limit) {
    return c.json(
      {
        error: 'amount_over_limit',
        message: `Por ahora el monto máximo por cobro es de $${limit.toFixed(2)}. Prepara el cobro con un monto menor.`,
      },
      422,
    )
  }

  const lead = await supabase
    .from('leads')
    .select('title, contact_id')
    .eq('organization_id', orgId)
    .eq('id', leadId)
    .maybeSingle()
  if (lead.error) throw new Error(`lead: ${lead.error.code}`)
  if (!lead.data) return notFound()

  let phoneNumber: string | null = null
  if (method === 'push') {
    const contact = await supabase
      .from('contacts')
      .select('phone')
      .eq('organization_id', orgId)
      .eq('id', lead.data.contact_id)
      .maybeSingle()
    if (contact.error) throw new Error(`contact: ${contact.error.code}`)
    phoneNumber = peyPhoneNumber(contact.data?.phone)
    if (!phoneNumber) {
      return c.json(
        {
          error: 'invalid_phone',
          message:
            'El contacto necesita un celular de México (10 dígitos) para recibir la solicitud. Agrégalo o cobra con código QR.',
        },
        422,
      )
    }
  }

  // Reclamo atómico: solo una petición pasa el borrador a "sending"; las demás no llaman a pey.
  const claimed = await service
    .from('payment_requests')
    .update({ status: 'sending' })
    .eq('id', id)
    .eq('organization_id', orgId)
    .eq('status', 'draft')
    .gt('expires_at', new Date().toISOString())
    .select('id')
  if (claimed.error) throw new Error(`claim: ${claimed.error.code}`)
  if (claimed.data.length === 0) {
    const current = await service
      .from('payment_requests')
      .select('status')
      .eq('id', id)
      .maybeSingle()
    return c.json({ id, status: current.data?.status ?? 'expired' })
  }

  const pey = createPeyClient(c.env.PEY_API_KEY, c.env.PEY_API_BASE_URL)
  const charge = {
    amount,
    concept: peyConcept(lead.data.title),
    expiration: EXPIRATION_SECONDS,
    metadata: { payment_request_id: id, organization_id: orgId },
  }
  const sentAt = new Date()
  let update: Database['public']['Tables']['payment_requests']['Update']
  try {
    const reference =
      method === 'push' && phoneNumber
        ? { provider_reference: (await pey.createPush({ ...charge, phoneNumber })).transactionId }
        : await pey
            .createQr(charge)
            .then((qr) => ({ provider_reference: qr.id, qr_image: qr.qrImage }))
    update = {
      status: 'pending',
      sent_at: sentAt.toISOString(),
      expires_at: new Date(sentAt.getTime() + EXPIRATION_SECONDS * 1000).toISOString(),
      ...reference,
    }
  } catch (error) {
    if (!(error instanceof PeyError)) throw error
    // Si pey sí alcanzó a crear el cobro (p. ej. se cortó la respuesta) y el cliente paga, el aviso firmado lo
    // registra de todos modos: apply_pey_payment acepta pagos de una solicitud fallida.
    logEvent(c, 'pey_charge_failed', error.type)
    update = { status: 'failed', failure_code: error.type }
  }

  const saved = await service
    .from('payment_requests')
    .update(update)
    .eq('id', id)
    .eq('status', 'sending')
  if (saved.error) throw new Error(`save: ${saved.error.code}`)
  if (update.status === 'failed') {
    return c.json(
      {
        error: 'provider_error',
        message:
          'El banco no aceptó la solicitud de cobro. No se cobró nada; intenta de nuevo en unos minutos.',
      },
      502,
    )
  }
  return c.json({ id, status: 'pending' })
})
