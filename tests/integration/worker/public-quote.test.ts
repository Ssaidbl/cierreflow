// Liga pública de la cotización contra Supabase LOCAL. pey está sustituido SOLO aquí (fetch hacia la URL de prueba de
// vitest.config.ts, un puerto local cerrado, lo responde la prueba); nada sale hacia api.pey.mx.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { CHARGES_PER_LINK_PER_DAY } from '../../../worker/routes/public-quote'
import app from '../../../worker/index'
import {
  admin,
  createDraft,
  createTestTenant,
  paymentEvent,
  signedHeaders,
  testEnv,
  type TestTenant,
} from './support/payments'

const PEY = testEnv.PEY_API_BASE_URL ?? ''
const realFetch = globalThis.fetch
const QUOTE_URL = 'http://localhost/api/v1/public/quote'

let peyCalls: { path: string; body: Record<string, unknown> }[] = []
let a: TestTenant
let b: TestTenant

const env = (overrides: Record<string, string | undefined> = {}) => ({
  ...testEnv,
  PEY_ALLOWED_ORG_IDS: `${a.organizationId},${b.organizationId}`,
  ...overrides,
})

async function post(path: string, body: unknown, overrides?: Record<string, string | undefined>) {
  const res = await app.request(
    `${QUOTE_URL}${path}`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    env(overrides),
  )
  return { status: res.status, body: await res.json<Record<string, unknown>>() }
}

const view = (token: string, overrides?: Record<string, string | undefined>) =>
  post('', { token }, overrides)
const charge = (token: string, method: string, overrides?: Record<string, string | undefined>) =>
  post('/charge', { token, method }, overrides)

async function newLink(tenant: TestTenant, deposit = 300): Promise<string> {
  const { data, error } = await tenant.client.rpc('create_quote_link', {
    p_lead_id: tenant.leadId,
    p_deposit_amount: deposit,
  })
  if (error || !data) throw new Error(`create_quote_link: ${error?.message}`)
  return data
}

beforeAll(async () => {
  ;[a, b] = await Promise.all([createTestTenant('liga-a'), createTestTenant('liga-b')])
})

afterAll(async () => {
  await Promise.all([a?.cleanup(), b?.cleanup()])
})

beforeEach(() => {
  peyCalls = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    if (!request.url.startsWith(PEY)) return realFetch(request)
    const path = new URL(request.url).pathname
    peyCalls.push({ path, body: await request.json<Record<string, unknown>>() })
    return path === '/codi/qr'
      ? Response.json(
          { id: 'QRLIGA0001', qrString: '{}', qrImage: 'iVBORw0KGgo=' },
          { status: 201 },
        )
      : Response.json({ transactionId: '01LIGAPUSH0000000000000000', codiId: '1'.repeat(20) })
  })
})

afterEach(async () => {
  vi.unstubAllGlobals()
  const service = admin()
  for (const tenant of [a, b]) {
    await service.from('payment_requests').delete().eq('organization_id', tenant.organizationId)
    await service.from('quote_links').delete().eq('organization_id', tenant.organizationId)
    await service.from('leads').update({ stage_id: tenant.firstStageId }).eq('id', tenant.leadId)
  }
})

describe('POST /api/v1/public/quote (lo que ve el cliente)', () => {
  it('muestra negocio, servicio, total y anticipo, sin datos internos ni del contacto', async () => {
    const token = await newLink(a, 300)
    const res = await view(token)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      service: 'Hojalatería y pintura (demo)',
      total: 1000,
      deposit: 300,
      pushPhoneLast4: '0001',
      canPay: true,
      payment: null,
    })
    expect(res.body.business).toMatch(/^Taller Worker /)
    const raw = JSON.stringify(res.body)
    for (const secret of [a.organizationId, a.leadId, '5511110001', 'Cliente Demo', token]) {
      expect(raw).not.toContain(secret)
    }
  })

  it('token mal formado, inventado o ausente: 404 con el mismo mensaje', async () => {
    const results = await Promise.all([
      view('no-es-un-token'),
      view('f'.repeat(64)),
      post('', {}),
      post('', 'texto'),
    ])
    for (const res of results) {
      expect(res).toEqual({
        status: 404,
        body: {
          error: 'not_found',
          message: 'Esta liga ya no está disponible. Pide una nueva al negocio.',
        },
      })
    }
  })

  it('cancelada, reemplazada o vencida: 404', async () => {
    const first = await newLink(a)
    const second = await newLink(a) // cancela la primera
    expect((await view(first)).status).toBe(404)
    expect((await view(second)).status).toBe(200)

    // Cancelar como lo hace la ficha: solo la liga abierta (una cancelada no se vuelve a tocar).
    const cancel = await a.client
      .from('quote_links')
      .update({ revoked_at: new Date().toISOString() })
      .eq('lead_id', a.leadId)
      .is('revoked_at', null)
    expect(cancel.error).toBeNull()
    expect((await view(second)).status).toBe(404)

    // La vigencia no se puede alargar ni acortar después (ni con la llave secreta): se crea una ya vencida.
    const third = await newLink(a)
    const extend = await admin()
      .from('quote_links')
      .update({ expires_at: new Date(Date.now() + 365 * 86_400_000).toISOString() })
      .eq('lead_id', a.leadId)
      .is('revoked_at', null)
    expect(extend.error?.code).toBe('42501')
    await a.client
      .from('quote_links')
      .update({ revoked_at: new Date().toISOString() })
      .eq('lead_id', a.leadId)
      .is('revoked_at', null)
    expect((await view(third)).status).toBe(404)

    const expired = [...crypto.getRandomValues(new Uint8Array(32))]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(expired))
    const inserted = await admin()
      .from('quote_links')
      .insert({
        organization_id: a.organizationId,
        lead_id: a.leadId,
        token_hash: [...new Uint8Array(digest)]
          .map((byte) => byte.toString(16).padStart(2, '0'))
          .join(''),
        deposit_amount: 100,
        expires_at: new Date(Date.now() - 1000).toISOString(),
      })
    expect(inserted.error).toBeNull()
    expect((await view(expired)).status).toBe(404)
  })

  it('oportunidad en la papelera: 404', async () => {
    const token = await newLink(b)
    await admin().from('leads').update({ deleted_at: new Date().toISOString() }).eq('id', b.leadId)
    try {
      expect((await view(token)).status).toBe(404)
    } finally {
      await admin().from('leads').update({ deleted_at: null }).eq('id', b.leadId)
    }
  })

  it('dice si el negocio no puede cobrar (no habilitado o anticipo mayor que el tope)', async () => {
    const token = await newLink(a, 300)
    expect((await view(token, { PEY_ALLOWED_ORG_IDS: b.organizationId })).body.canPay).toBe(false)
    expect((await view(token, { PEY_MAX_AMOUNT_MXN: '100' })).body.canPay).toBe(false)
    expect((await view(token, { PEY_CHARGES_ENABLED: 'false' })).body.canPay).toBe(false)
  })
})

describe('POST /api/v1/public/quote/charge (el cliente paga el anticipo)', () => {
  it('push: manda a pey el anticipo de la liga y el celular registrado; el cliente no elige ninguno', async () => {
    const token = await newLink(a, 300)
    const res = await post('/charge', {
      token,
      method: 'push',
      amount: 0.01,
      phoneNumber: '5500000000',
    })
    expect(res.status).toBe(200)
    expect(res.body.payment).toMatchObject({ status: 'pending', method: 'push' })
    expect(peyCalls).toHaveLength(1)
    expect(peyCalls[0]).toMatchObject({
      path: '/codi/pn',
      body: { amount: 300, phoneNumber: '5511110001', expiration: 600 },
    })
    const { data } = await admin()
      .from('payment_requests')
      .select('quote_link_id, amount, created_by')
      .eq('lead_id', a.leadId)
      .single()
    expect(data?.quote_link_id).toBeTypeOf('string')
    expect(data).toMatchObject({ amount: 300, created_by: null })
  })

  it('QR: devuelve la imagen para mostrarla', async () => {
    const token = await newLink(a, 300)
    const res = await charge(token, 'qr')
    expect(res.status).toBe(200)
    expect(res.body.payment).toMatchObject({
      status: 'pending',
      method: 'qr',
      qrImage: 'iVBORw0KGgo=',
    })
    expect(peyCalls[0]?.path).toBe('/codi/qr')
  })

  it('repetir la misma petición no manda otro cobro; cambiar de forma mientras hay uno en curso: 409', async () => {
    const token = await newLink(a)
    await Promise.all([charge(token, 'push'), charge(token, 'push'), charge(token, 'push')])
    expect(peyCalls).toHaveLength(1)
    const other = await charge(token, 'qr')
    expect(other.status).toBe(409)
    expect(other.body).toMatchObject({ error: 'charge_in_progress' })
    expect(peyCalls).toHaveLength(1)
  })

  it('si el negocio tiene un cobro preparado en la ficha: 409 y no llama a pey', async () => {
    const token = await newLink(a)
    await createDraft(a, 'push', 100)
    const res = await charge(token, 'qr')
    expect(res.status).toBe(409)
    expect(peyCalls).toEqual([])
  })

  it('un cobro vencido se marca y deja pedir otro', async () => {
    const token = await newLink(a)
    await charge(token, 'push')
    await admin()
      .from('payment_requests')
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq('lead_id', a.leadId)
    const res = await charge(token, 'qr')
    expect(res.status).toBe(200)
    expect(res.body.payment).toMatchObject({ status: 'pending', method: 'qr' })
    expect(peyCalls).toHaveLength(2)
  })

  it('negocio no habilitado, en pausa o anticipo mayor que el tope: 503 y no llama a pey', async () => {
    const token = await newLink(a, 300)
    for (const overrides of [
      { PEY_ALLOWED_ORG_IDS: b.organizationId },
      { PEY_CHARGES_ENABLED: 'false' },
      { PEY_MAX_AMOUNT_MXN: '100' },
      { PEY_API_KEY: undefined },
    ]) {
      const res = await charge(token, 'push', overrides)
      expect(res.status).toBe(503)
    }
    expect(peyCalls).toEqual([])
  })

  it('forma de pago inválida: 400; liga inválida: 404; sin celular de México solo QR', async () => {
    const token = await newLink(b)
    expect((await charge(token, 'tarjeta')).status).toBe(400)
    expect((await charge('0'.repeat(64), 'push')).status).toBe(404)
    await admin()
      .from('contacts')
      .update({ phone: '+14155550100' })
      .eq('organization_id', b.organizationId)
    try {
      expect((await view(token)).body.pushPhoneLast4).toBeNull()
      expect((await charge(token, 'push')).status).toBe(422)
      expect((await charge(token, 'qr')).status).toBe(200)
    } finally {
      await admin()
        .from('contacts')
        .update({ phone: '+525511110001' })
        .eq('organization_id', b.organizationId)
    }
  })

  it(`máximo ${CHARGES_PER_LINK_PER_DAY} cobros por liga en 24 h`, async () => {
    const token = await newLink(a)
    const { data: link } = await admin()
      .from('quote_links')
      .select('id')
      .eq('lead_id', a.leadId)
      .is('revoked_at', null)
      .single()
    await admin()
      .from('payment_requests')
      .insert(
        Array.from({ length: CHARGES_PER_LINK_PER_DAY }, () => ({
          organization_id: a.organizationId,
          lead_id: a.leadId,
          method: 'push',
          amount: 300,
          status: 'expired',
          quote_link_id: link?.id,
        })),
      )
    const res = await charge(token, 'push')
    expect(res.status).toBe(429)
    expect(res.body).toMatchObject({ error: 'too_many_charges' })
    expect(peyCalls).toEqual([])
  })

  it('de punta a punta: el banco confirma, la liga muestra pagado y no deja cobrar otra vez', async () => {
    const token = await newLink(a, 300)
    await charge(token, 'push')
    const { data: request } = await admin()
      .from('payment_requests')
      .select('id')
      .eq('lead_id', a.leadId)
      .single()
    const body = paymentEvent({
      requestId: request?.id ?? '',
      organizationId: a.organizationId,
      amount: 300,
      transactionId: `TXN-LIGA-${request?.id}`,
    })
    const webhook = await app.request(
      'http://localhost/api/v1/webhooks/pey',
      { method: 'POST', headers: await signedHeaders(body), body },
      env(),
    )
    expect(webhook.status).toBe(200)

    // Pagado el anticipo, la liga muestra el avance y el saldo; pedir otra vez el anticipo no cobra nada.
    const paid = await view(token)
    expect(paid.body).toMatchObject({
      stage: 'Autorizado',
      paid: 300,
      balance: 700,
      due: 'balance',
      dueAmount: 700,
      payment: null,
    })
    expect((await charge(token, 'qr')).body).toMatchObject({ due: 'balance', payment: null })
    expect(peyCalls).toHaveLength(1)
    const { data: lead } = await admin()
      .from('leads')
      .select('stage_id')
      .eq('id', a.leadId)
      .single()
    expect(lead?.stage_id).toBe(a.authorizedStageId)
  })

  it('el token de la Org B nunca muestra ni cobra nada de la Org A', async () => {
    await newLink(a)
    const tokenB = await newLink(b, 200)
    expect((await view(tokenB)).body).toMatchObject({ deposit: 200 })
    await charge(tokenB, 'qr')
    const { count } = await admin()
      .from('payment_requests')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', a.organizationId)
    expect(count).toBe(0)
  })
})

describe('POST /api/v1/public/quote/charge (el cliente paga el saldo)', () => {
  // Tope por cobro suficiente para el saldo de la oportunidad de prueba (vale 1000).
  const BIG = { PEY_MAX_AMOUNT_MXN: '1000' }
  const chargeKind = (token: string, method: string, kind: string) =>
    post('/charge', { token, method, kind }, BIG)

  /** El banco confirma el último cobro de la oportunidad (aviso firmado, como en producción). */
  async function bankConfirms(amount: number) {
    const { data: request } = await admin()
      .from('payment_requests')
      .select('id')
      .eq('lead_id', a.leadId)
      .order('created_at', { ascending: false })
      .limit(1)
      .single()
    const body = paymentEvent({
      requestId: request?.id ?? '',
      organizationId: a.organizationId,
      amount,
      transactionId: `TXN-SALDO-${request?.id}`,
    })
    const res = await app.request(
      'http://localhost/api/v1/webhooks/pey',
      { method: 'POST', headers: await signedHeaders(body), body },
      env(BIG),
    )
    expect(res.status).toBe(200)
  }

  it('no se cobra el saldo antes del anticipo', async () => {
    const token = await newLink(a, 300)
    const res = await chargeKind(token, 'qr', 'balance')
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ due: 'deposit', dueAmount: 300, payment: null })
    expect(peyCalls).toHaveLength(0)
  })

  it('anticipo y saldo desde la misma liga: el monto lo pone el servidor y al final la venta queda ganada', async () => {
    const token = await newLink(a, 300)
    await chargeKind(token, 'push', 'deposit')
    await bankConfirms(300)

    // El navegador no manda monto: aunque lo mandara, se cobra lo que falta según la base.
    const res = await post('/charge', { token, method: 'qr', kind: 'balance', amount: 1 }, BIG)
    expect(res.body).toMatchObject({
      due: 'balance',
      payment: { kind: 'balance', status: 'pending' },
    })
    expect(peyCalls).toHaveLength(2)
    expect(peyCalls[1]).toMatchObject({ path: '/codi/qr', body: { amount: 700 } })

    await bankConfirms(700)
    const done = await view(token, BIG)
    expect(done.body).toMatchObject({
      paid: 1000,
      balance: 0,
      due: null,
      canPay: false,
      payment: { kind: 'balance', status: 'paid' },
    })
    expect(done.body.stage).not.toBe('Autorizado')
    const { data: lead } = await admin().from('leads').select('status').eq('id', a.leadId).single()
    expect(lead?.status).toBe('won')

    // Ya no hay nada que cobrar.
    await chargeKind(token, 'qr', 'balance')
    expect(peyCalls).toHaveLength(2)
  })

  it('el saldo respeta el tope por cobro', async () => {
    const token = await newLink(a, 300)
    await chargeKind(token, 'push', 'deposit')
    await bankConfirms(300)
    const res = await post(
      '/charge',
      { token, method: 'qr', kind: 'balance' },
      { PEY_MAX_AMOUNT_MXN: '500' },
    )
    expect(res.status).toBe(503)
    expect((await view(token, { PEY_MAX_AMOUNT_MXN: '500' })).body).toMatchObject({ canPay: false })
    expect(peyCalls).toHaveLength(1)
  })

  it('rechaza un tipo de cobro inventado', async () => {
    const token = await newLink(a, 300)
    expect((await chargeKind(token, 'qr', 'propina')).status).toBe(400)
    expect(peyCalls).toHaveLength(0)
  })
})

describe('liga vencida con anticipo pagado', () => {
  /** Liga ya vencida (la vigencia no se puede cambiar después, ni con la llave secreta). */
  async function expiredLink(deposit: number): Promise<{ token: string; id: string }> {
    const token = [...crypto.getRandomValues(new Uint8Array(32))]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
    const { data, error } = await admin()
      .from('quote_links')
      .insert({
        organization_id: a.organizationId,
        lead_id: a.leadId,
        token_hash: [...new Uint8Array(digest)]
          .map((byte) => byte.toString(16).padStart(2, '0'))
          .join(''),
        deposit_amount: deposit,
        expires_at: new Date(Date.now() - 1000).toISOString(),
      })
      .select('id')
      .single()
    if (error) throw new Error(`quote_link: ${error.message}`)
    return { token, id: data.id }
  }

  it('sigue abierta mientras haya saldo: muestra el avance y cobra el saldo', async () => {
    const link = await expiredLink(300)
    expect((await view(link.token)).status).toBe(404)

    // El anticipo ya se pagó (pago confirmado por el banco, como lo escribe apply_pey_payment).
    const request = await admin()
      .from('payment_requests')
      .insert({
        organization_id: a.organizationId,
        lead_id: a.leadId,
        method: 'push',
        amount: 300,
        status: 'paid',
        paid_at: new Date().toISOString(),
        sent_at: new Date().toISOString(),
        quote_link_id: link.id,
      })
      .select('id')
      .single()
    expect(request.error).toBeNull()
    const payment = await admin()
      .from('payments')
      .insert({
        organization_id: a.organizationId,
        lead_id: a.leadId,
        payment_request_id: request.data?.id ?? '',
        provider_transaction_id: `TXN-VENCIDA-${request.data?.id}`,
        amount: 300,
        paid_at: new Date().toISOString(),
      })
    expect(payment.error).toBeNull()

    const res = await view(link.token, { PEY_MAX_AMOUNT_MXN: '1000' })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ due: 'balance', balance: 700, canPay: true })
    const charged = await post(
      '/charge',
      { token: link.token, method: 'qr', kind: 'balance' },
      { PEY_MAX_AMOUNT_MXN: '1000' },
    )
    expect(charged.body).toMatchObject({ payment: { kind: 'balance', status: 'pending' } })
    expect(peyCalls).toHaveLength(1)

    // Cancelada por el negocio, deja de abrirse aunque haya saldo.
    await admin()
      .from('quote_links')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', link.id)
    expect((await view(link.token)).status).toBe(404)
  })
})
