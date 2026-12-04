// POST /api/v1/webhooks/pey con avisos firmados de prueba, contra Supabase LOCAL (la función apply_pey_payment
// real). Ninguna prueba llama a pey: el aviso lo arma y lo firma la propia prueba con un secreto de prueba.
import { exports } from 'cloudflare:workers'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  parsePeyPaymentEvent,
  peyBaseUrl,
  peyConcept,
  peyPhoneNumber,
  verifyPeyWebhook,
} from '../../../worker/integrations/pey'
import app from '../../../worker/index'
import {
  createDraft,
  createTestTenant,
  leadState,
  markSent,
  paymentEvent,
  sign,
  signedHeaders,
  testEnv,
  type TestTenant,
} from './support/payments'

const SECRET = testEnv.PEY_WEBHOOK_SECRET ?? ''
const URL = 'http://localhost/api/v1/webhooks/pey'

const post = (body: string, headers: Record<string, string>) =>
  exports.default.fetch(URL, { method: 'POST', headers, body })

describe('firma Standard Webhooks', () => {
  const now = new Date('2026-12-04T12:00:00Z')
  const timestamp = Math.floor(now.getTime() / 1000)
  const body = '{"type":"codi.pn.payment_received"}'
  const headers = async (ts = timestamp, secret = SECRET) => ({
    id: 'msg_1',
    timestamp: String(ts),
    signature: await sign(secret, 'msg_1', ts, body),
  })

  it('acepta una firma válida', async () => {
    expect(await verifyPeyWebhook(SECRET, await headers(), body, now)).toBe(true)
  })

  it('acepta la firma válida entre varias (rotación del secreto)', async () => {
    const valid = await headers()
    const signature = `v1,AAAA v2,${valid.signature.slice(3)} ${valid.signature}`
    expect(await verifyPeyWebhook(SECRET, { ...valid, signature }, body, now)).toBe(true)
  })

  it('rechaza si cambió el cuerpo, el id o la marca de tiempo', async () => {
    const valid = await headers()
    expect(await verifyPeyWebhook(SECRET, valid, `${body} `, now)).toBe(false)
    expect(await verifyPeyWebhook(SECRET, { ...valid, id: 'msg_2' }, body, now)).toBe(false)
    expect(
      await verifyPeyWebhook(SECRET, { ...valid, timestamp: String(timestamp + 1) }, body, now),
    ).toBe(false)
  })

  it('rechaza una firma hecha con otro secreto', async () => {
    const other = await headers(timestamp, `whsec_${btoa('otro-secreto')}`)
    expect(await verifyPeyWebhook(SECRET, other, body, now)).toBe(false)
  })

  it('rechaza una marca de tiempo fuera de la tolerancia de 5 minutos, vieja o del futuro', async () => {
    expect(await verifyPeyWebhook(SECRET, await headers(timestamp - 301), body, now)).toBe(false)
    expect(await verifyPeyWebhook(SECRET, await headers(timestamp + 301), body, now)).toBe(false)
    expect(await verifyPeyWebhook(SECRET, await headers(timestamp - 299), body, now)).toBe(true)
  })

  it('rechaza cabeceras faltantes o mal formadas', async () => {
    const valid = await headers()
    expect(await verifyPeyWebhook(SECRET, { ...valid, id: undefined }, body, now)).toBe(false)
    expect(await verifyPeyWebhook(SECRET, { ...valid, signature: undefined }, body, now)).toBe(
      false,
    )
    expect(await verifyPeyWebhook(SECRET, { ...valid, timestamp: 'ayer' }, body, now)).toBe(false)
    expect(await verifyPeyWebhook(SECRET, { ...valid, signature: 'v1,%%%' }, body, now)).toBe(false)
    expect(await verifyPeyWebhook('whsec_', valid, body, now)).toBe(false)
  })
})

describe('lectura del aviso y datos para pey', () => {
  const ids = {
    requestId: '11111111-1111-4111-8111-111111111111',
    organizationId: '22222222-2222-4222-8222-222222222222',
  }

  it('lee un pago y no toma los datos bancarios', () => {
    const event = parsePeyPaymentEvent(
      JSON.parse(
        paymentEvent({ ...ids, amount: 150, transactionId: '01M3QR5E7XHXMNZDEPFH3JAWS0' }),
      ),
    )
    expect(event).toMatchObject({
      type: 'codi.pn.payment_received',
      transactionId: '01M3QR5E7XHXMNZDEPFH3JAWS0',
      amount: 150,
      trackingKey: '0192191042',
      paymentRequestId: ids.requestId,
      organizationId: ids.organizationId,
    })
    expect(JSON.stringify(event)).not.toContain('000000000000000000')
  })

  it('ignora otros eventos y cobros que no creó CierreFlow', () => {
    const base = JSON.parse(paymentEvent({ ...ids, amount: 150, transactionId: 'T1' })) as Record<
      string,
      unknown
    >
    expect(parsePeyPaymentEvent({ ...base, type: 'payment_link.status_updated' })).toBeNull()
    expect(
      parsePeyPaymentEvent({ ...base, metadata: { externalMetadata: { orderId: '12345' } } }),
    ).toBeNull()
    expect(parsePeyPaymentEvent({ ...base, amount: '150' })).toBeNull()
    expect(parsePeyPaymentEvent({ ...base, amount: 0 })).toBeNull()
    expect(parsePeyPaymentEvent(null)).toBeNull()
    expect(parsePeyPaymentEvent('x')).toBeNull()
  })

  it('concepto sin acentos ni símbolos y de 40 caracteres como máximo', () => {
    expect(peyConcept('Afinación mayor #12 (demo)')).toBe('Anticipo Afinacion mayor 12 demo')
    expect(peyConcept('x'.repeat(80)).length).toBe(40)
  })

  it('solo celulares de México, en 10 dígitos', () => {
    expect(peyPhoneNumber('+525511110001')).toBe('5511110001')
    expect(peyPhoneNumber('+14155550100')).toBeNull()
    expect(peyPhoneNumber(null)).toBeNull()
  })

  it('la URL del API solo se puede cambiar por una dirección local', () => {
    expect(peyBaseUrl(undefined)).toBe('https://api.pey.mx')
    expect(peyBaseUrl('http://127.0.0.1:4010')).toBe('http://127.0.0.1:4010')
    expect(peyBaseUrl('https://otro-servidor.example.com')).toBe('https://api.pey.mx')
  })
})

describe('POST /api/v1/webhooks/pey', () => {
  let a: TestTenant
  let b: TestTenant
  let requestA: string
  let requestB: string

  beforeAll(async () => {
    ;[a, b] = await Promise.all([createTestTenant('a'), createTestTenant('b')])
    requestA = await createDraft(a, 'push', 250.5)
    requestB = await createDraft(b, 'qr', 100)
    await Promise.all([markSent(requestA), markSent(requestB)])
  })

  afterAll(async () => {
    await Promise.all([a?.cleanup(), b?.cleanup()])
  })

  const eventA = (transactionId: string, amount = 250.5) =>
    paymentEvent({ requestId: requestA, organizationId: a.organizationId, amount, transactionId })

  it('firma inválida: 401 y no cambia nada', async () => {
    const body = eventA('TXN-INVALIDA')
    const headers = await signedHeaders(body, { secret: `whsec_${btoa('secreto-del-atacante')}` })
    const res = await post(body, headers)
    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ error: 'invalid_signature' })
    expect(await leadState(a, requestA)).toMatchObject({
      request: { status: 'pending' },
      payments: [],
      events: [],
    })
  })

  it('sin cabeceras de firma: 401', async () => {
    const res = await post(eventA('TXN-SIN-FIRMA'), { 'content-type': 'application/json' })
    expect(res.status).toBe(401)
  })

  it('cuerpo alterado después de firmar: 401', async () => {
    const headers = await signedHeaders(eventA('TXN-1', 0.01))
    const res = await post(eventA('TXN-1', 250.5), headers)
    expect(res.status).toBe(401)
  })

  it('fuera de la tolerancia de la marca de tiempo: 401 y no cambia nada', async () => {
    const body = eventA('TXN-VIEJA')
    const res = await post(body, await signedHeaders(body, { ageSeconds: 600 }))
    expect(res.status).toBe(401)
    expect((await leadState(a, requestA)).payments).toEqual([])
  })

  it('de otra organización: el aviso no liga y ningún negocio cambia', async () => {
    // Solicitud del negocio A presentada como si fuera del negocio B.
    const body = paymentEvent({
      requestId: requestA,
      organizationId: b.organizationId,
      amount: 250.5,
      transactionId: 'TXN-CRUZADA',
    })
    const res = await post(body, await signedHeaders(body))
    expect(res.status).toBe(200)
    expect(await leadState(a, requestA)).toMatchObject({
      request: { status: 'pending' },
      payments: [],
      events: [],
    })
    expect(await leadState(b, requestB)).toMatchObject({
      request: { status: 'pending' },
      payments: [],
    })
  })

  it('firma válida: registra el pago una vez, deja la actividad y mueve la oportunidad a «Autorizado»', async () => {
    const body = eventA('TXN-A-1')
    const headers = await signedHeaders(body, { id: 'msg_pago_a' })
    const res = await post(body, headers)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ received: true })

    const state = await leadState(a, requestA)
    expect(state.request?.status).toBe('paid')
    expect(state.payments).toHaveLength(1)
    expect(Number(state.payments[0]?.amount)).toBe(250.5)
    expect(state.paymentActivities).toBe(1)
    expect(state.stageChanges).toBe(1)
    expect(state.lead).toEqual({ stage_id: a.authorizedStageId, status: 'open' })
    expect(state.events).toEqual([{ status: 'processed' }])
  })

  it('repetida: el mismo aviso, y la misma transacción con otro id, responden 200 sin duplicar', async () => {
    const body = eventA('TXN-A-1')
    const same = await post(body, await signedHeaders(body, { id: 'msg_pago_a' }))
    const otherId = await post(body, await signedHeaders(body, { id: 'msg_pago_a_reintento' }))
    expect(same.status).toBe(200)
    expect(otherId.status).toBe(200)

    const state = await leadState(a, requestA)
    expect(state.payments).toHaveLength(1)
    expect(state.paymentActivities).toBe(1)
    expect(state.stageChanges).toBe(1)
  })

  it('el pago del negocio A no tocó al negocio B, y el de B solo toca a B', async () => {
    expect(await leadState(b, requestB)).toMatchObject({
      request: { status: 'pending' },
      payments: [],
      paymentActivities: 0,
      lead: { stage_id: b.firstStageId },
    })
    const body = paymentEvent({
      requestId: requestB,
      organizationId: b.organizationId,
      amount: 100,
      transactionId: 'TXN-B-1',
      type: 'codi.qr.payment_received',
    })
    expect((await post(body, await signedHeaders(body))).status).toBe(200)
    expect(await leadState(b, requestB)).toMatchObject({
      request: { status: 'paid' },
      lead: { stage_id: b.authorizedStageId },
    })
    expect((await leadState(a, requestA)).payments).toHaveLength(1)
  })

  it('un evento firmado de otro tipo se ignora con 200', async () => {
    const body = JSON.stringify({ type: 'payment_link.status_updated', id: 'x' })
    expect((await post(body, await signedHeaders(body))).status).toBe(200)
  })

  it('un aviso demasiado grande se rechaza antes de verificar', async () => {
    const body = 'x'.repeat(300 * 1024)
    expect((await post(body, await signedHeaders(body))).status).toBe(413)
  })

  it('sin el secreto del webhook configurado: 503, no procesa', async () => {
    const body = eventA('TXN-SIN-SECRETO')
    const res = await app.request(
      URL,
      { method: 'POST', headers: await signedHeaders(body), body },
      { ...testEnv, PEY_WEBHOOK_SECRET: undefined },
    )
    expect(res.status).toBe(503)
    expect(await res.json()).toMatchObject({ error: 'not_configured' })
  })
})
