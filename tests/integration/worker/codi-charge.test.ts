// Rutas autenticadas del cobro con CoDi contra Supabase LOCAL. pey está sustituido SOLO aquí: fetch hacia la URL
// de prueba (vitest.config.ts → PEY_API_BASE_URL, un puerto local cerrado) lo responde la propia prueba; todo lo
// demás (Supabase local) pasa tal cual. Ninguna prueba llama a api.pey.mx.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import app from '../../../worker/index'
import {
  admin,
  createDraft,
  createTestTenant,
  leadState,
  paymentEvent,
  signedHeaders,
  testEnv,
  type TestTenant,
} from './support/payments'

const PEY = testEnv.PEY_API_BASE_URL ?? ''
const realFetch = globalThis.fetch

type PeyCall = { path: string; authorization: string | null; body: Record<string, unknown> }
let peyCalls: PeyCall[] = []
let peyReply: () => Response = () => Response.json({})

let a: TestTenant
let b: TestTenant

const base = (orgId: string) => `http://localhost/api/v1/organizations/${orgId}`
const env = (overrides: Record<string, string | undefined> = {}) => ({
  ...testEnv,
  PEY_ALLOWED_ORG_IDS: `${a.organizationId}, ${b.organizationId}`,
  ...overrides,
})
const auth = (tenant: TestTenant) => ({ authorization: `Bearer ${tenant.jwt}` })

function send(
  tenant: TestTenant,
  requestId: string,
  overrides?: Record<string, string | undefined>,
) {
  return app.request(
    `${base(tenant.organizationId)}/payment-requests/${requestId}/send`,
    { method: 'POST', headers: auth(tenant) },
    env(overrides),
  )
}

beforeAll(async () => {
  ;[a, b] = await Promise.all([createTestTenant('cobro-a'), createTestTenant('cobro-b')])
})

afterAll(async () => {
  await Promise.all([a?.cleanup(), b?.cleanup()])
})

beforeEach(() => {
  peyCalls = []
  peyReply = () =>
    Response.json({ transactionId: '01TESTPUSH0000000000000000', codiId: '1'.repeat(20) })
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    if (!request.url.startsWith(PEY)) return realFetch(request)
    peyCalls.push({
      path: new URL(request.url).pathname,
      authorization: request.headers.get('authorization'),
      body: await request.json<Record<string, unknown>>(),
    })
    return peyReply()
  })
})

afterEach(async () => {
  vi.unstubAllGlobals()
  // Cada prueba empieza sin cobros en curso (una oportunidad solo admite uno a la vez).
  await admin()
    .from('payment_requests')
    .delete()
    .in('organization_id', [a.organizationId, b.organizationId])
})

describe('autenticación y membresía', () => {
  it('sin sesión o con un token inventado: 401', async () => {
    const url = `${base(a.organizationId)}/payments/config`
    expect((await app.request(url, {}, env())).status).toBe(401)
    const fake = await app.request(
      url,
      { headers: { authorization: 'Bearer no.es.un-jwt' } },
      env(),
    )
    expect(fake.status).toBe(401)
  })

  it('una persona de otro negocio: 403, sin revelar nada', async () => {
    const res = await app.request(
      `${base(a.organizationId)}/payments/config`,
      { headers: auth(b) },
      env(),
    )
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: 'forbidden' })
  })

  it('no envía la solicitud de otro negocio, ni por la URL ajena ni por la propia', async () => {
    const draft = await createDraft(a, 'push', 100)
    const viaTheirs = await app.request(
      `${base(a.organizationId)}/payment-requests/${draft}/send`,
      { method: 'POST', headers: auth(b) },
      env(),
    )
    const viaOwn = await app.request(
      `${base(b.organizationId)}/payment-requests/${draft}/send`,
      { method: 'POST', headers: auth(b) },
      env(),
    )
    expect(viaTheirs.status).toBe(403)
    expect(viaOwn.status).toBe(404)
    expect(peyCalls).toEqual([])
    expect((await leadState(a, draft)).request?.status).toBe('draft')
  })
})

describe('GET …/payments/config', () => {
  const config = async (overrides?: Record<string, string | undefined>) => {
    const res = await app.request(
      `${base(a.organizationId)}/payments/config`,
      { headers: auth(a) },
      env(overrides),
    )
    return { status: res.status, body: await res.json() }
  }

  it('disponible, con el tope configurado', async () => {
    expect(await config()).toEqual({
      status: 200,
      body: { available: true, reason: null, maxAmount: 500 },
    })
  })

  it('tope de $0.01 por omisión', async () => {
    expect((await config({ PEY_MAX_AMOUNT_MXN: undefined })).body).toMatchObject({
      maxAmount: 0.01,
    })
    expect((await config({ PEY_MAX_AMOUNT_MXN: 'mucho' })).body).toMatchObject({ maxAmount: 0.01 })
  })

  it('dice por qué no se puede cobrar: sin secretos, en pausa o negocio no habilitado', async () => {
    expect((await config({ PEY_API_KEY: undefined })).body).toMatchObject({
      available: false,
      reason: 'not_configured',
    })
    expect((await config({ PEY_WEBHOOK_SECRET: undefined })).body).toMatchObject({
      reason: 'not_configured',
    })
    expect((await config({ PEY_CHARGES_ENABLED: 'false' })).body).toMatchObject({
      reason: 'paused',
    })
    expect((await config({ PEY_CHARGES_ENABLED: undefined })).body).toMatchObject({
      reason: 'paused',
    })
    expect((await config({ PEY_ALLOWED_ORG_IDS: b.organizationId })).body).toMatchObject({
      reason: 'not_enabled',
    })
    expect((await config({ PEY_ALLOWED_ORG_IDS: undefined })).body).toMatchObject({
      reason: 'not_enabled',
    })
  })
})

describe('comodín de negocios habilitados', () => {
  it('"*" solo vale con el doble local de pey, nunca con el API real', async () => {
    const config = async (overrides: Record<string, string | undefined>) => {
      const url = `${base(a.organizationId)}/payments/config`
      return (await app.request(url, { headers: auth(a) }, env(overrides))).json()
    }
    expect(await config({ PEY_ALLOWED_ORG_IDS: '*' })).toMatchObject({ available: true })
    expect(await config({ PEY_ALLOWED_ORG_IDS: '*', PEY_API_BASE_URL: undefined })).toMatchObject({
      reason: 'not_enabled',
    })
    expect(
      await config({ PEY_ALLOWED_ORG_IDS: '*', PEY_API_BASE_URL: 'https://api.pey.mx' }),
    ).toMatchObject({ reason: 'not_enabled' })
  })
})

describe('POST …/payment-requests/:id/send', () => {
  it('push: manda a pey el monto de la base y el celular del contacto, y deja la solicitud esperando el pago', async () => {
    const draft = await createDraft(a, 'push', 250.5)
    const res = await send(a, draft)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ id: draft, status: 'pending' })

    expect(peyCalls).toEqual([
      {
        path: '/codi/pn',
        authorization: `Bearer ${testEnv.PEY_API_KEY}`,
        body: {
          amount: 250.5,
          phoneNumber: '5511110001',
          concept: 'Anticipo Hojalateria y pintura demo',
          expiration: 600,
          metadata: { payment_request_id: draft, organization_id: a.organizationId },
        },
      },
    ])
    expect((await leadState(a, draft)).request).toMatchObject({
      status: 'pending',
      provider_reference: '01TESTPUSH0000000000000000',
    })
  })

  it('el cuerpo de la petición no cambia el monto: solo cuenta lo guardado en la base', async () => {
    const draft = await createDraft(a, 'push', 100)
    const res = await app.request(
      `${base(a.organizationId)}/payment-requests/${draft}/send`,
      {
        method: 'POST',
        headers: { ...auth(a), 'content-type': 'application/json' },
        body: JSON.stringify({ amount: 0.01, phoneNumber: '5500000000', status: 'paid' }),
      },
      env(),
    )
    expect(res.status).toBe(200)
    expect(peyCalls[0]?.body).toMatchObject({ amount: 100, phoneNumber: '5511110001' })
  })

  it('idempotente: repetir el envío, incluso al mismo tiempo, manda un solo cobro a pey', async () => {
    const draft = await createDraft(a, 'push', 100)
    const results = await Promise.all([send(a, draft), send(a, draft), send(a, draft)])
    expect(results.map((res) => res.status)).toEqual([200, 200, 200])
    const again = await send(a, draft)
    expect(await again.json()).toEqual({ id: draft, status: 'pending' })
    expect(peyCalls).toHaveLength(1)
  })

  it('QR: pide la imagen y la guarda para mostrarla', async () => {
    peyReply = () =>
      Response.json(
        { id: 'AB12CD34EF', qrString: '{"TYP":1}', qrImage: 'iVBORw0KGgo=' },
        { status: 201 },
      )
    const draft = await createDraft(a, 'qr', 80)
    expect((await send(a, draft)).status).toBe(200)
    expect(peyCalls[0]).toMatchObject({
      path: '/codi/qr',
      body: { amount: 80, generateImage: true },
    })
    expect(peyCalls[0]?.body).not.toHaveProperty('phoneNumber')
    expect((await leadState(a, draft)).request).toMatchObject({
      status: 'pending',
      provider_reference: 'AB12CD34EF',
      qr_image: 'iVBORw0KGgo=',
    })
  })

  it('tope de monto: no llama a pey y el borrador sigue como estaba', async () => {
    const draft = await createDraft(a, 'push', 500.01)
    const res = await send(a, draft)
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ error: 'amount_over_limit' })
    const byDefault = await send(a, draft, { PEY_MAX_AMOUNT_MXN: undefined })
    expect(byDefault.status).toBe(422)
    expect(peyCalls).toEqual([])
    expect((await leadState(a, draft)).request?.status).toBe('draft')
  })

  it('cobros en pausa, sin secretos o negocio no habilitado: 503 y no llama a pey', async () => {
    const draft = await createDraft(a, 'push', 100)
    for (const [overrides, reason] of [
      [{ PEY_CHARGES_ENABLED: 'false' }, 'paused'],
      [{ PEY_API_KEY: undefined }, 'not_configured'],
      [{ PEY_ALLOWED_ORG_IDS: b.organizationId }, 'not_enabled'],
    ] as const) {
      const res = await send(a, draft, overrides)
      expect(res.status).toBe(503)
      expect(await res.json()).toMatchObject({ error: 'payments_unavailable', reason })
    }
    expect(peyCalls).toEqual([])
    expect((await leadState(a, draft)).request?.status).toBe('draft')
  })

  it('push sin celular de México: 422 y no llama a pey', async () => {
    await admin()
      .from('contacts')
      .update({ phone: '+14155550100' })
      .eq('organization_id', b.organizationId)
    const draft = await createDraft(b, 'push', 100)
    const res = await send(b, draft)
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ error: 'invalid_phone' })
    expect(peyCalls).toEqual([])
  })

  it('pey rechaza la solicitud: 502, queda como fallida con el tipo de error y se puede preparar otra', async () => {
    peyReply = () =>
      Response.json(
        {
          error: {
            message: 'API key does not have CoDi enabled',
            type: 'INVALID_STATE',
            requestId: 'r1',
          },
        },
        { status: 400 },
      )
    const draft = await createDraft(a, 'push', 100)
    const res = await send(a, draft)
    expect(res.status).toBe(502)
    expect(await res.json()).toMatchObject({ error: 'provider_error' })
    expect((await leadState(a, draft)).request).toMatchObject({
      status: 'failed',
      failure_code: 'INVALID_STATE',
    })
    await expect(createDraft(a, 'push', 100)).resolves.toBeTypeOf('string')
  })

  it('un borrador vencido ya no se envía', async () => {
    const draft = await createDraft(a, 'push', 100)
    await admin()
      .from('payment_requests')
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq('id', draft)
    expect((await send(a, draft)).status).toBe(200)
    expect(peyCalls).toEqual([])
  })

  it('de punta a punta: enviar, aviso firmado del banco y oportunidad en «Autorizado»', async () => {
    const draft = await createDraft(a, 'push', 250.5)
    await send(a, draft)
    const body = paymentEvent({
      requestId: draft,
      organizationId: a.organizationId,
      amount: 250.5,
      transactionId: `TXN-${draft}`,
    })
    const webhook = await app.request(
      'http://localhost/api/v1/webhooks/pey',
      { method: 'POST', headers: await signedHeaders(body), body },
      env(),
    )
    expect(webhook.status).toBe(200)
    expect(await leadState(a, draft)).toMatchObject({
      request: { status: 'paid' },
      paymentActivities: 1,
      lead: { stage_id: a.authorizedStageId, status: 'open' },
    })
  })
})
