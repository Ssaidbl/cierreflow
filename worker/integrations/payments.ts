// Contrato desacoplado de cobro (docs/INTEGRATIONS.md §2). En el MVP NO hay ningún proveedor conectado ni
// cobros reales: este archivo define lo que deberá cumplir Stripe o Mercado Pago (worker/integrations/stripe.ts
// o mercadopago.ts, cuando existan), para que el resto del Worker no dependa de un proveedor concreto.
//
// Reglas que este contrato fija (docs/PROMPT-ORIGINAL.md §10):
//   - Un plan NUNCA se activa desde el navegador. organization_subscriptions no tiene privilegios de escritura
//     para `authenticated` (pgTAP 950); solo el Worker, con la llave secreta, la cambiará.
//   - Un pago NUNCA se marca como exitoso sin confirmación del proveedor: hace falta un webhook con firma válida
//     (verifyWebhook) Y una consulta directa al proveedor (lookupPayment) que coincida con lo que el servidor
//     espera cobrar (confirmsActivation). La URL de regreso del checkout (success_url) no activa nada.
//   - El precio sale de la tabla `plans` en el servidor; el navegador solo dice qué plan quiere.

export type PaymentProviderId = 'stripe' | 'mercadopago'

/** Montos en centavos (enteros) para no arrastrar errores de punto flotante. */
export type Money = { amountCents: number; currency: 'MXN' }

export type CheckoutRequest = {
  organizationId: string
  planCode: string
  /** Precio leído por el servidor de `plans.price_monthly`, nunca enviado por el navegador. */
  price: Money
  successUrl: string
  cancelUrl: string
  /** Llave de idempotencia para el proveedor: repetir la petición no crea dos cobros. */
  idempotencyKey: string
}

export type CheckoutSession = {
  /** Página de pago alojada por el proveedor (sin datos de tarjeta en CierreFlow). */
  url: string
  providerReference: string
}

export type PaymentEventType =
  | 'payment_succeeded'
  | 'payment_failed'
  | 'subscription_renewed'
  | 'subscription_canceled'
  | 'refunded'
  | 'dispute_opened'

/** Lo único que el resto del Worker conoce de un webhook, después de verificar su firma. */
export type NormalizedPaymentEvent = {
  provider: PaymentProviderId
  /** Id del evento en el proveedor: se guarda con índice único para no procesarlo dos veces. */
  eventId: string
  type: PaymentEventType
  providerReference: string
  organizationId: string
  planCode: string
  price: Money
  occurredAt: Date
}

export type ProviderPaymentStatus = {
  provider: PaymentProviderId
  providerReference: string
  status: 'paid' | 'pending' | 'failed' | 'refunded' | 'canceled'
  organizationId: string
  planCode: string
  price: Money
}

export interface PaymentProvider {
  readonly id: PaymentProviderId
  /** Crea la página de pago alojada. No activa nada. */
  createCheckout(request: CheckoutRequest): Promise<CheckoutSession>
  /**
   * Verifica la firma del webhook con el cuerpo crudo y el secreto del proveedor (en tiempo constante, con
   * tolerancia de la marca de tiempo) y lo normaliza. Lanza WebhookVerificationError si no es auténtico.
   */
  verifyWebhook(request: Request): Promise<NormalizedPaymentEvent>
  /** Consulta el pago o la suscripción directamente en el proveedor, con la llave secreta. */
  lookupPayment(providerReference: string): Promise<ProviderPaymentStatus>
  cancelSubscription(providerReference: string): Promise<void>
}

/** Webhook sin firma válida: se responde 400 y no se procesa. */
export class WebhookVerificationError extends Error {
  constructor(message = 'La firma del webhook no es válida.') {
    super(message)
    this.name = 'WebhookVerificationError'
  }
}

/**
 * ¿Se puede activar el plan? Solo si el evento (ya verificado por su firma) y la consulta directa al proveedor
 * coinciden entre sí y con lo que el servidor espera cobrar: mismo proveedor, referencia, negocio, plan, monto
 * y moneda, y el proveedor dice `paid`. Cualquier diferencia → no se activa (y se revisa a mano).
 */
export function confirmsActivation(
  event: NormalizedPaymentEvent,
  lookup: ProviderPaymentStatus,
  expected: { organizationId: string; planCode: string; price: Money },
): boolean {
  const samePrice = (a: Money, b: Money) =>
    a.amountCents === b.amountCents && a.currency === b.currency
  return (
    (event.type === 'payment_succeeded' || event.type === 'subscription_renewed') &&
    lookup.status === 'paid' &&
    event.provider === lookup.provider &&
    event.providerReference === lookup.providerReference &&
    event.organizationId === expected.organizationId &&
    lookup.organizationId === expected.organizationId &&
    event.planCode === expected.planCode &&
    lookup.planCode === expected.planCode &&
    samePrice(event.price, expected.price) &&
    samePrice(lookup.price, expected.price)
  )
}
