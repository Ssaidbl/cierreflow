import { Hono } from 'hono'

import { parsePeyPaymentEvent, verifyPeyWebhook } from '../integrations/pey'
import { logEvent } from '../services/log'
import { serviceClient } from '../services/supabase'
import type { AppEnv } from '../types'

// POST /api/v1/webhooks/pey — avisos de pago de pey (docs/INTEGRATIONS.md §1.2 y §2.7).
// Sin JWT: la única autenticación es la firma. Camino: cuerpo crudo → tamaño → firma y marca de tiempo → leer →
// apply_pey_payment (una transacción que registra el aviso, el pago, la actividad y el cambio de etapa, una vez).
// Nunca se registra el cuerpo: trae datos bancarios del pagador.

const MAX_BODY_BYTES = 256 * 1024

export const peyWebhook = new Hono<AppEnv>()

peyWebhook.post('/', async (c) => {
  const secret = c.env.PEY_WEBHOOK_SECRET
  const supabase = serviceClient(c.env)
  if (!secret || !supabase) {
    // 503: pey reintenta más tarde; el pago no se pierde por un secreto que falta.
    logEvent(c, 'pey_webhook_not_configured')
    return c.json(
      { error: 'not_configured', message: 'Los avisos de pago no están configurados.' },
      503,
    )
  }

  if (Number(c.req.header('content-length') ?? 0) > MAX_BODY_BYTES) {
    return c.json({ error: 'payload_too_large', message: 'El aviso es demasiado grande.' }, 413)
  }
  const rawBody = await c.req.text()
  if (rawBody.length > MAX_BODY_BYTES) {
    return c.json({ error: 'payload_too_large', message: 'El aviso es demasiado grande.' }, 413)
  }

  const eventId = c.req.header('webhook-id')
  const valid = await verifyPeyWebhook(
    secret,
    {
      id: eventId,
      timestamp: c.req.header('webhook-timestamp'),
      signature: c.req.header('webhook-signature'),
    },
    rawBody,
  )
  if (!valid || !eventId || eventId.length > 200) {
    return c.json({ error: 'invalid_signature', message: 'La firma del aviso no es válida.' }, 401)
  }

  let body: unknown = null
  try {
    body = JSON.parse(rawBody)
  } catch {
    // Firmado pero ilegible: no hay nada que reintentar.
  }
  const event = parsePeyPaymentEvent(body)
  if (!event) {
    // Otro tipo de evento, o un cobro que no creó CierreFlow. 200 para que pey no lo reintente durante días.
    logEvent(c, 'pey_webhook_ignored')
    return c.json({ received: true })
  }

  const { data, error } = await supabase.rpc('apply_pey_payment', {
    p_event_id: eventId,
    p_event_type: event.type,
    p_organization_id: event.organizationId,
    p_payment_request_id: event.paymentRequestId,
    p_transaction_id: event.transactionId,
    p_amount: event.amount,
    p_paid_at: event.paidAt.toISOString(),
    p_tracking_key: event.trackingKey as string,
  })
  // Si la base falla, 500 (app.onError): pey reintenta y, como nada quedó guardado, se procesa completo.
  if (error) throw new Error(`apply_pey_payment: ${error.code}`)
  if (data !== 'applied' && data !== 'duplicate') logEvent(c, `pey_webhook_${data}`)
  return c.json({ received: true })
})
