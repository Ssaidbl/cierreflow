import { createHmac } from 'node:crypto'
import { createServer, type Server } from 'node:http'

import type { APIRequestContext, Page } from '@playwright/test'

import { expectAccessible } from './support/axe'
import { expect, test } from './support/fixtures'
import { signIn } from './support/helpers'
import { localSql, type Tenant } from './support/local-db'
import { E2E_PEY } from './support/pey-double.config'

// Cobro del anticipo con CoDi, de punta a punta en la app real (Worker en workerd + Supabase local). El proveedor
// está sustituido SOLO aquí: el Worker de las E2E apunta a un doble local de pey (scripts/write-e2e-worker-vars.mjs)
// que levanta esta misma prueba, y el aviso del banco lo firma la prueba con el secreto de prueba. Nada sale hacia
// api.pey.mx. Un solo worker: el doble usa un puerto fijo.
test.describe.configure({ mode: 'serial' })

type PeyCall = { path: string; authorization: string | undefined; body: Record<string, unknown> }

let server: Server
let calls: PeyCall[] = []

test.beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk: Buffer) => (raw += chunk.toString()))
    req.on('end', () => {
      calls.push({
        path: req.url ?? '',
        authorization: req.headers.authorization,
        body: JSON.parse(raw) as Record<string, unknown>,
      })
      const qr = req.url === '/codi/qr'
      res.writeHead(qr ? 201 : 200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify(
          qr
            ? { id: 'E2EQR00001', qrString: '{"TYP":1}', qrImage: ONE_PIXEL_PNG }
            : { transactionId: '01E2EPUSH00000000000000000', codiId: '1'.repeat(20) },
        ),
      )
    })
  })
  await new Promise<void>((resolve) => server.listen(E2E_PEY.port, '127.0.0.1', resolve))
})

test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
})

test.beforeEach(() => {
  calls = []
})

// PNG de 1×1 (no es un QR real): basta para comprobar que la imagen que devuelve el proveedor se muestra.
const ONE_PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const LEAD = 'Afinación mayor (demo)' // $3,500, de José (+52 55 1111 0002), en «Nuevo»

/** El embudo por defecto no trae «Autorizado»: el owner la agrega, como lo haría en Configuración. */
function addAuthorizedStage(tenant: Tenant) {
  localSql(`
    begin;
    select set_config('request.jwt.claims', json_build_object('sub', '${tenant.owner.id}', 'role', 'authenticated')::text, true);
    select public.add_pipeline_stage(p.id, 'Autorizado') from public.pipelines p
    where p.organization_id = '${tenant.organizationId}' and p.is_default;
    commit;`)
}

async function openLead(page: Page, tenant: Tenant) {
  const id = localSql(
    `select id from public.leads where organization_id = '${tenant.organizationId}' and title = '${LEAD}';`,
  )
  await signIn(page, tenant.owner.email)
  await page.goto(`/app/${tenant.organizationId}/oportunidades/${id}`)
  await expect(page.getByRole('heading', { name: LEAD })).toBeVisible()
  return id
}

async function prepare(page: Page, amount: string, method: 'Solicitud al celular' | 'Código QR') {
  await page.getByRole('button', { name: 'Cobrar anticipo' }).click()
  await page.getByLabel('Monto del anticipo').fill(amount)
  await page.getByRole('radio', { name: method }).check()
  await page.getByRole('button', { name: 'Preparar cobro' }).click()
  await expect(page.getByText('Revisa el cobro antes de enviarlo.')).toBeVisible()
}

/** Aviso de pago como el de pey, firmado (Standard Webhooks) con el secreto de prueba. */
function bankNotice(request: APIRequestContext, call: PeyCall, id: string, transactionId: string) {
  const body = JSON.stringify({
    amount: call.body.amount,
    apiKeyId: '01M3QMMR6X9CBVDY1SF3G8QWNW',
    concept: call.body.concept,
    datePaid: Math.floor(Date.now() / 1000),
    metadata: {
      clabe: '000000000000000000',
      trackingKey: '0192191042',
      externalMetadata: call.body.metadata,
    },
    numRef: '0',
    transactionId,
    type: 'codi.pn.payment_received',
  })
  const timestamp = Math.floor(Date.now() / 1000)
  const key = Buffer.from(E2E_PEY.webhookSecret.replace('whsec_', ''), 'base64')
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')
  return request.post('/api/v1/webhooks/pey', {
    headers: {
      'content-type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': String(timestamp),
      'webhook-signature': `v1,${signature}`,
    },
    data: body,
  })
}

test('cobrar el anticipo: preparar, confirmar, esperar y pagado; la oportunidad pasa a «Autorizado»', async ({
  page,
  request,
  tenant,
}) => {
  addAuthorizedStage(tenant)
  await openLead(page, tenant)
  const card = page.locator('[data-slot="card"]', {
    has: page.getByRole('heading', { name: 'Anticipo' }),
  })

  // Validación en línea: el tope de las pruebas es $500 y la oportunidad vale $3,500.
  await card.getByRole('button', { name: 'Cobrar anticipo' }).click()
  await card.getByLabel('Monto del anticipo').fill('600')
  await card.getByRole('button', { name: 'Preparar cobro' }).click()
  await expect(card.getByText('Por ahora el monto máximo por cobro es de $500.00.')).toBeVisible()
  await card.getByRole('button', { name: 'Cancelar' }).click()

  // Preparar: todavía no sale nada hacia el banco.
  await prepare(page, '350', 'Solicitud al celular')
  await expect(card.getByText('$350.00')).toBeVisible()
  expect(calls).toHaveLength(0)

  // Confirmar: el Worker manda a pey el monto guardado y el celular del contacto.
  await card.getByRole('button', { name: 'Confirmar y enviar' }).click()
  await expect(card.getByText('Esperando el pago de $350.00')).toBeVisible()
  expect(calls).toHaveLength(1)
  const call = calls[0]
  expect(call).toMatchObject({
    path: '/codi/pn',
    authorization: `Bearer ${E2E_PEY.apiKey}`,
    body: { amount: 350, phoneNumber: '5511110002', expiration: 600 },
  })
  await expect(page.getByText('Nuevo', { exact: true }).first()).toBeVisible()

  // Un aviso con firma inválida no cambia nada.
  const forged = await request.post('/api/v1/webhooks/pey', {
    headers: { 'webhook-id': 'x', 'webhook-timestamp': '1', 'webhook-signature': 'v1,AAAA' },
    data: '{}',
  })
  expect(forged.status()).toBe(401)
  await expect(card.getByText('Esperando el pago de $350.00')).toBeVisible()

  // El banco confirma: la pantalla cambia sola a pagado, la etapa a «Autorizado» y queda en el historial.
  expect((await bankNotice(request, call, 'msg_e2e_1', 'TXN-E2E-1')).status()).toBe(200)
  await expect(card.getByText('Anticipo pagado')).toBeVisible({ timeout: 15_000 })
  await expect(card.getByText('$350.00')).toBeVisible()
  await expect(page.getByText('Pago recibido')).toBeVisible()
  await expect(page.getByText('Autorizado').first()).toBeVisible()
  await expect(card.getByRole('button', { name: /Cobrar/ })).toHaveCount(0)

  // El mismo aviso repetido no duplica el pago.
  expect((await bankNotice(request, call, 'msg_e2e_1', 'TXN-E2E-1')).status()).toBe(200)
  expect((await bankNotice(request, call, 'msg_e2e_2', 'TXN-E2E-1')).status()).toBe(200)
  await page.reload()
  await expect(page.getByText('Pago recibido')).toHaveCount(1)
  expect(
    localSql(
      `select count(*) || '|' || (select status from public.leads where organization_id = '${tenant.organizationId}' and title = '${LEAD}')
       from public.payments where organization_id = '${tenant.organizationId}';`,
    ),
  ).toBe('1|open')

  // El Inicio muestra el anticipo cobrado (que no sea venta lo prueba pgTAP 999).
  await page.getByRole('link', { name: 'Inicio', exact: true }).click()
  await expect(page.getByTestId('dashboard-collected')).toHaveText('$350.00 (1 pago)')
})

test('código QR, cancelar un cobro preparado y cobro vencido', async ({ page, tenant }) => {
  await openLead(page, tenant)
  const card = page.locator('[data-slot="card"]', {
    has: page.getByRole('heading', { name: 'Anticipo' }),
  })

  // Cancelar un cobro preparado: no se envía nada.
  await prepare(page, '100', 'Código QR')
  await card.getByRole('button', { name: 'Cancelar cobro' }).click()
  await expect(card.getByRole('button', { name: 'Cobrar anticipo' })).toBeVisible()
  expect(calls).toHaveLength(0)

  // QR: se muestra la imagen que devolvió el proveedor.
  await prepare(page, '100', 'Código QR')
  await card.getByRole('button', { name: 'Confirmar y enviar' }).click()
  await expect(
    card.getByRole('img', { name: 'Código QR de CoDi para pagar el anticipo' }),
  ).toBeVisible()
  expect(calls[0]).toMatchObject({ path: '/codi/qr', body: { amount: 100, generateImage: true } })

  // Pasa la vigencia sin pago: la sección lo dice y deja cobrar de nuevo.
  localSql(
    `update public.payment_requests set expires_at = now() - interval '1 minute' where organization_id = '${tenant.organizationId}';
     select private.expire_payment_requests();`,
  )
  await expect(card.getByText('El último cobro venció sin pagarse. No se cobró nada.')).toBeVisible(
    {
      timeout: 15_000,
    },
  )
  await expect(card.getByRole('button', { name: 'Cobrar de nuevo' })).toBeVisible()

  // El Inicio avisa del anticipo sin pagar y deja escribirle al cliente por WhatsApp.
  await page.getByRole('link', { name: 'Inicio', exact: true }).click()
  const unpaid = page.getByTestId('dashboard-unpaid-item')
  await expect(unpaid).toHaveCount(1)
  await expect(unpaid).toContainText(LEAD)
  await expect(unpaid).toContainText('$100.00 · Venció el')
  await expect(unpaid.getByRole('button', { name: 'Enviar WhatsApp' })).toBeVisible()
})

test('si el cobro no está configurado, la ficha lo dice y no ofrece cobrar', async ({
  page,
  tenant,
}) => {
  // Lo que responde el Worker cuando faltan los secretos (worker/routes/payments.ts, probado en
  // tests/integration/worker/codi-charge.test.ts).
  await page.route('**/api/v1/organizations/*/payments/config', (route) =>
    route.fulfill({ json: { available: false, reason: 'not_configured', maxAmount: 0.01 } }),
  )
  await openLead(page, tenant)
  await expect(
    page.getByText('El cobro con CoDi todavía no está conectado en CierreFlow.'),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: /Cobrar/ })).toHaveCount(0)
  // Sin cobro disponible tampoco se ofrece la liga para el cliente.
  await expect(page.getByRole('heading', { name: 'Liga para tu cliente' })).toHaveCount(0)
})

// ── Liga pública de la cotización ────────────────────────────────────────────

test('liga de la cotización: el cliente la abre sin cuenta, paga el anticipo y el negocio lo ve', async ({
  page,
  browser,
  request,
  tenant,
}) => {
  addAuthorizedStage(tenant)
  await openLead(page, tenant)
  const card = page.locator('[data-slot="card"]', {
    has: page.getByRole('heading', { name: 'Liga para tu cliente' }),
  })

  // Validación en línea (tope de las pruebas: $500) y generar la liga.
  await card.getByLabel('Anticipo a cobrar').fill('600')
  await card.getByRole('button', { name: 'Generar liga' }).click()
  await expect(card.getByText('Por ahora el anticipo máximo es de $500.00.')).toBeVisible()
  await card.getByLabel('Anticipo a cobrar').fill('300')
  await card.getByRole('button', { name: 'Generar liga' }).click()
  const url = await card.getByLabel('Liga de la cotización').inputValue()
  expect(url).toMatch(/\/cotizacion#[0-9a-f]{64}$/)
  const whatsapp = await card
    .getByRole('link', { name: 'Enviar por WhatsApp' })
    .getAttribute('href')
  expect(whatsapp).toContain('https://wa.me/525511110002?text=')
  expect(decodeURIComponent(whatsapp ?? '')).toContain(url)
  // La base solo guarda la huella del token.
  const token = url.split('#')[1] ?? ''
  expect(localSql(`select count(*) from public.quote_links where token_hash = '${token}';`)).toBe(
    '0',
  )

  // El cliente, en otro navegador y sin sesión.
  const client = await browser.newContext({ locale: 'es-MX', timezoneId: 'America/Mexico_City' })
  try {
    const quote = await client.newPage()
    await quote.goto(url)
    await expect(quote.getByRole('heading', { name: tenant.organizationName })).toBeVisible()
    await expect(quote.getByRole('heading', { name: LEAD })).toBeVisible()
    await expect(quote.getByText('$3,500.00')).toBeVisible()
    await expect(quote.getByText('$300.00')).toBeVisible()
    await expect(quote.getByText('José')).toHaveCount(0)
    await expectAccessible(quote, 'liga de la cotización')

    await quote
      .getByRole('button', { name: 'Recibir la solicitud en mi celular terminado en 0002' })
      .click()
    await expect(quote.getByText('Esperando tu pago de $300.00')).toBeVisible()
    expect(calls).toHaveLength(1)
    const call = calls[0]
    expect(call).toMatchObject({
      path: '/codi/pn',
      body: { amount: 300, phoneNumber: '5511110002', expiration: 600 },
    })

    // El negocio ve el cobro en curso en la ficha.
    await page.reload()
    await expect(page.getByText('Esperando el pago de $300.00')).toBeVisible()

    // El banco confirma: la liga del cliente y la ficha del negocio cambian solas.
    expect((await bankNotice(request, call, 'msg_liga_1', 'TXN-LIGA-1')).status()).toBe(200)
    await expect(quote.getByText('¡Pago recibido!')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('Anticipo pagado')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('Autorizado').first()).toBeVisible()

    // El negocio cancela la liga: deja de abrirse.
    await page.getByRole('button', { name: 'Cancelar liga' }).click()
    await expect(page.getByRole('button', { name: 'Generar liga' })).toBeVisible()
    await quote.reload()
    await expect(
      quote.getByRole('heading', { name: 'Esta liga ya no está disponible' }),
    ).toBeVisible()

    // Una liga inventada responde igual.
    await quote.goto(`/cotizacion#${'f'.repeat(64)}`)
    await expect(
      quote.getByRole('heading', { name: 'Esta liga ya no está disponible' }),
    ).toBeVisible()
  } finally {
    await client.close()
  }
})

test('liga de la cotización: el cliente ve el avance, paga el saldo y la venta queda ganada', async ({
  page,
  browser,
  request,
  tenant,
}) => {
  // Valor de $400 para que el saldo ($100) quepa en el tope de las pruebas ($500 por cobro).
  localSql(
    `update public.leads set value = 400 where organization_id = '${tenant.organizationId}' and title = '${LEAD}';`,
  )
  addAuthorizedStage(tenant)
  await openLead(page, tenant)
  await page.getByLabel('Anticipo a cobrar').fill('300')
  await page.getByRole('button', { name: 'Generar liga' }).click()
  const url = await page.getByLabel('Liga de la cotización').inputValue()

  const client = await browser.newContext({ locale: 'es-MX', timezoneId: 'America/Mexico_City' })
  try {
    const quote = await client.newPage()
    await quote.goto(url)
    await expect(quote.getByTestId('quote-stage')).toHaveText('Nuevo')

    // Anticipo.
    await quote
      .getByRole('button', { name: 'Recibir la solicitud en mi celular terminado en 0002' })
      .click()
    await expect(quote.getByText('Esperando tu pago de $300.00')).toBeVisible()
    expect((await bankNotice(request, calls[0], 'msg_saldo_1', 'TXN-SALDO-1')).status()).toBe(200)

    // La misma liga muestra el avance y ofrece el saldo, calculado por el servidor.
    await expect(quote.getByText('¡Pago recibido!')).toBeVisible({ timeout: 15_000 })
    await expect(quote.getByTestId('quote-stage')).toHaveText('Autorizado')
    await expect(quote.getByTestId('quote-balance')).toHaveText('$100.00')
    await expect(
      quote.getByRole('heading', { name: 'Pagar el saldo de $100.00 con CoDi' }),
    ).toBeVisible()
    await expectAccessible(quote, 'liga de la cotización con saldo')

    // Saldo.
    await quote.getByRole('button', { name: 'Pagar con código QR' }).click()
    await expect(quote.getByText('Esperando tu pago de $100.00')).toBeVisible()
    expect(calls).toHaveLength(2)
    expect(calls[1]).toMatchObject({ path: '/codi/qr', body: { amount: 100 } })
    expect((await bankNotice(request, calls[1], 'msg_saldo_2', 'TXN-SALDO-2')).status()).toBe(200)

    await expect(quote.getByText(/no tienes saldo pendiente/)).toBeVisible({ timeout: 15_000 })
    await expect(quote.getByTestId('quote-stage')).toHaveText('Ganado')
    await expect(quote.getByTestId('quote-balance')).toHaveText('$0.00')

    // El negocio lo ve en la ficha, y la oportunidad cuenta como venta registrada.
    await page.reload()
    await expect(page.getByTestId('deposit-balance-paid')).toContainText('$100.00')
    expect(
      localSql(
        `select status from public.leads where organization_id = '${tenant.organizationId}' and title = '${LEAD}';`,
      ),
    ).toBe('won')
  } finally {
    await client.close()
  }
})

test('liga de la cotización: QR en la pantalla del cliente', async ({ page, browser, tenant }) => {
  await openLead(page, tenant)
  await page.getByLabel('Anticipo a cobrar').fill('150')
  await page.getByRole('button', { name: 'Generar liga' }).click()
  const url = await page.getByLabel('Liga de la cotización').inputValue()

  const client = await browser.newContext({ locale: 'es-MX', timezoneId: 'America/Mexico_City' })
  try {
    const quote = await client.newPage()
    await quote.goto(url)
    await quote.getByRole('button', { name: 'Pagar con código QR' }).click()
    await expect(
      quote.getByRole('img', { name: 'Código QR de CoDi para pagar el anticipo' }),
    ).toBeVisible()
    expect(calls[0]).toMatchObject({ path: '/codi/qr', body: { amount: 150, generateImage: true } })
  } finally {
    await client.close()
  }
})
