// Integración angosta con pey (https://docs.pey.mx, OpenAPI 2026-10-20) para cobrar con CoDi el anticipo de una
// oportunidad. No usa el contrato PaymentProvider (payments.ts), que es para cobrar la suscripción de CierreFlow.
//
// Solo tres cosas: crear una solicitud de pago al celular (push), crear un QR y verificar/leer los avisos
// firmados. pey no tiene ambiente de pruebas: todo lo que salga de aquí con la llave real es un cobro real.
// La llave (PEY_API_KEY) y el secreto del webhook (PEY_WEBHOOK_SECRET) solo existen como secrets del Worker.

const PEY_API_URL = 'https://api.pey.mx'
const REQUEST_TIMEOUT_MS = 15_000

/** Tolerancia de la marca de tiempo del aviso (Standard Webhooks recomienda 5 minutos). */
export const WEBHOOK_TOLERANCE_SECONDS = 300

/** Error que devolvió pey (`{ error: { type, message, requestId } }`) o un fallo de red (`type: 'NETWORK'`). */
export class PeyError extends Error {
  readonly type: string
  readonly status: number
  constructor(type: string, status: number) {
    // Sin el mensaje de pey: podría repetir datos de la petición (teléfono) y este error llega a los logs.
    super(`pey respondió ${status} (${type})`)
    this.name = 'PeyError'
    this.type = type
    this.status = status
  }
}

/**
 * URL base del API. Solo se puede cambiar por una dirección local (el doble de pruebas de las E2E): así una
 * variable mal puesta nunca manda la llave real a otro servidor.
 */
export function peyBaseUrl(override: string | undefined): string {
  if (!override) return PEY_API_URL
  const url = new URL(override)
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return PEY_API_URL
  return url.origin
}

/** Lo que viaja en `metadata` y pey devuelve en `metadata.externalMetadata` de cada aviso. */
export type PeyChargeMetadata = { payment_request_id: string; organization_id: string }

type ChargeInput = {
  amount: number
  concept: string
  /** Segundos; pey exige al menos 360. */
  expiration: number
  metadata: PeyChargeMetadata
}

export type PeyClient = {
  /** Solicitud de pago al celular. `phoneNumber`: 10 dígitos. */
  createPush(input: ChargeInput & { phoneNumber: string }): Promise<{ transactionId: string }>
  createQr(input: ChargeInput): Promise<{ id: string; qrImage: string | null }>
}

export function createPeyClient(apiKey: string, baseUrlOverride?: string): PeyClient {
  const baseUrl = peyBaseUrl(baseUrlOverride)

  async function post(
    path: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    let response: Response
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch {
      throw new PeyError('NETWORK', 0)
    }
    const data: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const type = (data as { error?: { type?: unknown } } | null)?.error?.type
      throw new PeyError(typeof type === 'string' ? type.slice(0, 100) : 'UNKNOWN', response.status)
    }
    if (typeof data !== 'object' || data === null)
      throw new PeyError('INVALID_RESPONSE', response.status)
    return data as Record<string, unknown>
  }

  return {
    async createPush({ phoneNumber, ...charge }) {
      const data = await post('/codi/pn', { ...charge, phoneNumber })
      if (typeof data.transactionId !== 'string') throw new PeyError('INVALID_RESPONSE', 200)
      return { transactionId: data.transactionId }
    },
    async createQr(charge) {
      const data = await post('/codi/qr', { ...charge, generateImage: true })
      if (typeof data.id !== 'string') throw new PeyError('INVALID_RESPONSE', 201)
      return { id: data.id, qrImage: typeof data.qrImage === 'string' ? data.qrImage : null }
    },
  }
}

/** Concepto que ve el cliente en su banco: sin acentos ni símbolos y de 40 caracteres como máximo (límite del QR). */
export function peyConcept(title: string): string {
  const clean = title
    .normalize('NFD')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return `Anticipo ${clean}`.trim().slice(0, 40).trim()
}

/** Teléfono de México en E.164 (+52 y 10 dígitos) → los 10 dígitos que pide pey. Otro país: null. */
export function peyPhoneNumber(e164: string | null | undefined): string | null {
  const match = /^\+52(\d{10})$/.exec(e164 ?? '')
  return match?.[1] ?? null
}

// ── Avisos (webhooks) ────────────────────────────────────────────────────────

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  try {
    return Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
  } catch {
    return null
  }
}

/**
 * Verifica la firma Standard Webhooks (https://www.standardwebhooks.com) de un aviso de pey:
 * HMAC-SHA256 de `"<webhook-id>.<webhook-timestamp>.<cuerpo crudo>"` con el secreto (base64, tras `whsec_`),
 * comparado con cada firma `v1,<base64>` de la cabecera. crypto.subtle.verify compara en tiempo constante.
 * La marca de tiempo debe estar dentro de la tolerancia (ni vieja ni del futuro): evita reenviar un aviso capturado.
 */
export async function verifyPeyWebhook(
  secret: string,
  headers: { id?: string; timestamp?: string; signature?: string },
  rawBody: string,
  now: Date = new Date(),
): Promise<boolean> {
  const { id, timestamp, signature } = headers
  if (!id || !timestamp || !signature || !/^\d{1,12}$/.test(timestamp)) return false
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > WEBHOOK_TOLERANCE_SECONDS) return false

  const keyBytes = base64ToBytes(secret.startsWith('whsec_') ? secret.slice(6) : secret)
  if (!keyBytes || keyBytes.length === 0) return false
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  const signed = new TextEncoder().encode(`${id}.${timestamp}.${rawBody}`)

  for (const candidate of signature.split(' ')) {
    const [version, value] = candidate.split(',')
    if (version !== 'v1' || !value) continue
    const bytes = base64ToBytes(value)
    if (bytes && (await crypto.subtle.verify('HMAC', key, bytes, signed))) return true
  }
  return false
}

export const PEY_PAYMENT_EVENTS = ['codi.pn.payment_received', 'codi.qr.payment_received'] as const

export type PeyPaymentEvent = {
  type: (typeof PEY_PAYMENT_EVENTS)[number]
  transactionId: string
  amount: number
  paidAt: Date
  trackingKey: string | null
  /** De `metadata.externalMetadata`: lo que CierreFlow mandó al crear el cobro. */
  paymentRequestId: string
  organizationId: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Lee un aviso de pago ya verificado. Devuelve null si no es un pago CoDi o si no trae los datos con los que
 * CierreFlow lo liga a una solicitud (p. ej. un cobro creado fuera de CierreFlow con la misma llave).
 * A propósito NO lee `metadata.clabe` ni los demás datos bancarios: no se guardan ni se registran.
 */
export function parsePeyPaymentEvent(body: unknown): PeyPaymentEvent | null {
  if (typeof body !== 'object' || body === null) return null
  const event = body as Record<string, unknown>
  const type = PEY_PAYMENT_EVENTS.find((item) => item === event.type)
  const metadata = (event.metadata ?? {}) as Record<string, unknown>
  const external = (metadata.externalMetadata ?? {}) as Record<string, unknown>
  const { transactionId, amount, datePaid } = event
  const { payment_request_id: requestId, organization_id: organizationId } = external
  if (
    !type ||
    typeof transactionId !== 'string' ||
    transactionId.length < 1 ||
    transactionId.length > 100 ||
    typeof amount !== 'number' ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    typeof datePaid !== 'number' ||
    !Number.isFinite(datePaid) ||
    typeof requestId !== 'string' ||
    !UUID.test(requestId) ||
    typeof organizationId !== 'string' ||
    !UUID.test(organizationId)
  ) {
    return null
  }
  return {
    type,
    transactionId,
    amount,
    paidAt: new Date(datePaid * 1000),
    trackingKey: typeof metadata.trackingKey === 'string' ? metadata.trackingKey : null,
    paymentRequestId: requestId.toLowerCase(),
    organizationId: organizationId.toLowerCase(),
  }
}
