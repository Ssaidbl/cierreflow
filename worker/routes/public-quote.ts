import { Hono } from 'hono'

import { peyPhoneNumber } from '../integrations/pey'
import { maxAmount, PROVIDER_ERROR_MESSAGE, sendCharge, unavailable } from '../services/charges'
import { serviceClient } from '../services/supabase'
import type { AppEnv } from '../types'

// Liga pública de la cotización (docs/API.md §2.1, docs/SECURITY.md §5). Sin sesión: la única llave es el token de
// la liga (256 bits). El token viaja en el CUERPO de un POST, nunca en la URL: no queda en registros ni en cachés,
// y la página lo lee del fragmento (#) de su dirección, que el navegador no envía.
//
//   POST /api/v1/public/quote          { token }                  → lo que ve el cliente
//   POST /api/v1/public/quote/charge   { token, method, kind }    → pide el cobro (push o QR) del anticipo o del saldo
//
// Se lee con la llave secreta, pero solo lo de ESA liga. El cliente nunca elige monto ni teléfono: el anticipo es
// el de la liga, el saldo lo calcula el servidor (valor − pagos confirmados; la base lo vuelve a comprobar) y la
// solicitud va al celular que el negocio registró. `kind` solo confirma qué vio el cliente: si ya no es lo que toca
// cobrar, no se cobra nada y se devuelve la vista al día. Una liga cancelada, vencida, de una oportunidad cerrada sin
// pagos o inexistente responde lo mismo (no revela cuál es el caso).

const TOKEN = /^[0-9a-f]{64}$/
/** Cobros que se pueden pedir desde una misma liga en 24 h (evita mandar solicitudes sin fin al celular). */
export const CHARGES_PER_LINK_PER_DAY = 10

const UNAVAILABLE_MESSAGE = 'Esta liga ya no está disponible. Pide una nueva al negocio.'

type Env = AppEnv['Bindings']

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function readBody(req: { json: () => Promise<unknown> }): Promise<Record<string, unknown>> {
  const body: unknown = await req.json().catch(() => null)
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
}

type QuoteContext = Awaited<ReturnType<typeof loadQuote>>

/** La liga vigente y lo que hace falta de su oportunidad, o null si no está disponible. */
async function loadQuote(env: Env, token: unknown) {
  const service = serviceClient(env)
  if (!service || typeof token !== 'string' || !TOKEN.test(token)) return null

  const link = await service
    .from('quote_links')
    .select('id, organization_id, lead_id, deposit_amount, expires_at, revoked_at')
    .eq('token_hash', await sha256Hex(token))
    .maybeSingle()
  if (link.error) throw new Error(`quote_link: ${link.error.code}`)
  if (!link.data || link.data.revoked_at) return null
  // Vencida: solo sigue abierta si ya hay pagos (saldo por cobrar o comprobante). Se revisa abajo.
  const linkExpired = new Date(link.data.expires_at) <= new Date()

  const [lead, organization, requests, payments] = await Promise.all([
    service
      .from('leads')
      .select('title, value, status, deleted_at, contact_id, stage_id')
      .eq('organization_id', link.data.organization_id)
      .eq('id', link.data.lead_id)
      .maybeSingle(),
    service.from('organizations').select('name').eq('id', link.data.organization_id).maybeSingle(),
    service
      .from('payment_requests')
      .select('id, kind, status, method, expires_at, paid_at, qr_image, created_at')
      .eq('quote_link_id', link.data.id)
      .order('created_at', { ascending: false })
      .limit(CHARGES_PER_LINK_PER_DAY + 1),
    // Todos los pagos de la oportunidad, también los que el negocio cobró desde la ficha.
    service
      .from('payments')
      .select('amount')
      .eq('organization_id', link.data.organization_id)
      .eq('lead_id', link.data.lead_id),
  ])
  if (lead.error) throw new Error(`lead: ${lead.error.code}`)
  if (organization.error) throw new Error(`organization: ${organization.error.code}`)
  if (requests.error) throw new Error(`payment_requests: ${requests.error.code}`)
  if (payments.error) throw new Error(`payments: ${payments.error.code}`)
  if (!lead.data || !organization.data || lead.data.deleted_at) return null

  const paidTotal = cents(payments.data.reduce((sum, item) => sum + Number(item.amount), 0))
  // Una oportunidad cerrada o una liga vencida solo se muestran si ya hay pagos: el cliente paga el saldo cuando
  // termine el trabajo (aunque pasen más de 7 días) o ve su comprobante.
  if ((lead.data.status !== 'open' || linkExpired) && paidTotal === 0) return null

  const [contact, stage] = await Promise.all([
    service
      .from('contacts')
      .select('phone')
      .eq('organization_id', link.data.organization_id)
      .eq('id', lead.data.contact_id)
      .maybeSingle(),
    service.from('pipeline_stages').select('name').eq('id', lead.data.stage_id).maybeSingle(),
  ])
  if (contact.error) throw new Error(`contact: ${contact.error.code}`)
  if (stage.error) throw new Error(`stage: ${stage.error.code}`)

  const balance = Math.max(0, cents(lead.data.value - paidTotal))
  // Qué toca cobrar: el anticipo hasta que se haya pagado al menos eso; después, el saldo completo; después, nada.
  const due: ChargeKind | null =
    lead.data.status !== 'open'
      ? null
      : paidTotal < link.data.deposit_amount
        ? 'deposit'
        : balance > 0
          ? 'balance'
          : null

  return {
    service,
    link: link.data,
    lead: lead.data,
    organizationName: organization.data.name,
    stageName: stage.data?.name ?? null,
    phoneNumber: peyPhoneNumber(contact.data?.phone),
    requests: requests.data,
    paidTotal,
    balance,
    due,
    dueAmount: due === 'deposit' ? link.data.deposit_amount : due === 'balance' ? balance : 0,
  }
}

type ChargeKind = 'deposit' | 'balance'

/** Pesos con 2 decimales, sin errores de punto flotante al sumar. */
function cents(value: number): number {
  return Math.round(value * 100) / 100
}

/** Lo que ve el cliente. Sin ids internos, sin nombre del contacto y con el celular enmascarado. */
function view(env: Env, quote: NonNullable<QuoteContext>) {
  // El cobro que se muestra: el último de lo que toca cobrar o, si ya no toca nada, el último pagado (comprobante).
  const latest = quote.due
    ? (quote.requests.find((item) => item.kind === quote.due) ?? null)
    : (quote.requests.find((item) => item.status === 'paid') ?? null)
  const now = Date.now()
  const open =
    latest &&
    (latest.status === 'draft' || latest.status === 'sending' || latest.status === 'pending')
  const status = open && new Date(latest.expires_at).getTime() <= now ? 'expired' : latest?.status
  const reason = unavailable(env, quote.link.organization_id)
  return {
    business: quote.organizationName,
    service: quote.lead.title,
    total: quote.lead.value,
    deposit: quote.link.deposit_amount,
    expiresAt: quote.link.expires_at,
    /** Etapa actual del trabajo (el avance que ve el cliente). */
    stage: quote.stageName,
    paid: quote.paidTotal,
    balance: quote.balance,
    due: quote.due,
    dueAmount: quote.dueAmount,
    pushPhoneLast4: quote.phoneNumber ? quote.phoneNumber.slice(-4) : null,
    canPay: reason === null && quote.due !== null && quote.dueAmount <= maxAmount(env),
    payment: latest
      ? {
          kind: latest.kind,
          status,
          method: latest.method,
          expiresAt: latest.expires_at,
          paidAt: latest.paid_at,
          qrImage: status === 'pending' ? latest.qr_image : null,
        }
      : null,
  }
}

export const publicQuote = new Hono<AppEnv>()

publicQuote.post('/', async (c) => {
  const quote = await loadQuote(c.env, (await readBody(c.req)).token)
  if (!quote) return c.json({ error: 'not_found', message: UNAVAILABLE_MESSAGE }, 404)
  return c.json(view(c.env, quote))
})

publicQuote.post('/charge', async (c) => {
  const body = await readBody(c.req)
  const method = body.method
  if (method !== 'push' && method !== 'qr') {
    return c.json({ error: 'invalid_method', message: 'Elige cómo quieres pagar.' }, 400)
  }
  // Sin `kind` (versión anterior de la página) se entiende el anticipo.
  const kind = body.kind ?? 'deposit'
  if (kind !== 'deposit' && kind !== 'balance') {
    return c.json({ error: 'invalid_kind', message: 'Recarga la página e intenta de nuevo.' }, 400)
  }
  const quote = await loadQuote(c.env, body.token)
  if (!quote) return c.json({ error: 'not_found', message: UNAVAILABLE_MESSAGE }, 404)
  const { service, link, lead } = quote
  const respond = async () => c.json(view(c.env, (await loadQuote(c.env, body.token)) ?? quote))

  // Ya no toca cobrar eso (se pagó mientras tanto): no se cobra nada y la página se pone al día.
  if (quote.due !== kind) return respond()
  const amount = quote.dueAmount

  const reason = unavailable(c.env, link.organization_id)
  if (reason || !c.env.PEY_API_KEY || amount > maxAmount(c.env)) {
    return c.json(
      {
        error: 'payments_unavailable',
        message:
          'Este negocio todavía no puede recibir pagos con CoDi. Contáctalo para pagar de otra forma.',
      },
      503,
    )
  }
  if (method === 'push' && !quote.phoneNumber) {
    return c.json({ error: 'invalid_phone', message: 'Para este pago usa el código QR.' }, 422)
  }

  // Un cobro en curso para la oportunidad (de la liga o del negocio). Si ya venció, se marca para poder pedir otro.
  const active = await service
    .from('payment_requests')
    .select('id, kind, status, method, quote_link_id, expires_at')
    .eq('lead_id', link.lead_id)
    .in('status', ['draft', 'sending', 'pending'])
    .maybeSingle()
  if (active.error) throw new Error(`active: ${active.error.code}`)
  if (active.data) {
    if (new Date(active.data.expires_at) <= new Date()) {
      const expired = await service
        .from('payment_requests')
        .update({ status: 'expired' })
        .eq('id', active.data.id)
        .in('status', ['draft', 'sending', 'pending'])
      if (expired.error) throw new Error(`expire: ${expired.error.code}`)
    } else if (
      active.data.quote_link_id === link.id &&
      active.data.method === method &&
      active.data.kind === kind
    ) {
      // Repetir la petición (doble clic, recarga) no manda otro cobro.
      return respond()
    } else {
      return c.json(
        {
          error: 'charge_in_progress',
          message:
            'Ya hay un cobro en curso para este trabajo. Espera unos minutos e intenta de nuevo.',
        },
        409,
      )
    }
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const recent = quote.requests.filter((item) => item.created_at >= since).length
  if (recent >= CHARGES_PER_LINK_PER_DAY) {
    return c.json(
      {
        error: 'too_many_charges',
        message:
          'Se pidieron demasiados cobros desde esta liga hoy. Intenta mañana o contacta al negocio.',
      },
      429,
    )
  }

  const created = await service
    .from('payment_requests')
    .insert({
      organization_id: link.organization_id,
      lead_id: link.lead_id,
      method,
      amount,
      kind,
      quote_link_id: link.id,
    })
    .select('id')
    .single()
  if (created.error) {
    // Otra petición creó el cobro al mismo tiempo (índice de un cobro en curso por oportunidad).
    if (created.error.code === '23505') return respond()
    throw new Error(`insert: ${created.error.code}`)
  }

  const outcome = await sendCharge(
    c,
    { ...c.env, PEY_API_KEY: c.env.PEY_API_KEY },
    service,
    {
      id: created.data.id,
      organizationId: link.organization_id,
      method,
      amount,
    },
    { title: lead.title, phoneNumber: quote.phoneNumber },
  )
  if (outcome.kind === 'failed') {
    return c.json({ error: 'provider_error', message: PROVIDER_ERROR_MESSAGE }, 502)
  }
  return respond()
})
