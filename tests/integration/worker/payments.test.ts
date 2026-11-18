// Contrato de cobro (worker/integrations/payments.ts): un plan solo se activa con un webhook verificado Y una
// consulta al proveedor que coincidan con lo que el servidor espera cobrar. Nada que venga del navegador basta.
import { describe, expect, it } from 'vitest'

import {
  confirmsActivation,
  WebhookVerificationError,
  type NormalizedPaymentEvent,
  type ProviderPaymentStatus,
} from '../../../worker/integrations/payments'

const expected = {
  organizationId: 'org-a',
  planCode: 'inicial',
  price: { amountCents: 79_900, currency: 'MXN' as const },
}
const event: NormalizedPaymentEvent = {
  provider: 'stripe',
  eventId: 'evt_1',
  type: 'payment_succeeded',
  providerReference: 'sub_1',
  organizationId: 'org-a',
  planCode: 'inicial',
  price: { amountCents: 79_900, currency: 'MXN' },
  occurredAt: new Date('2026-11-18T00:00:00Z'),
}
const lookup: ProviderPaymentStatus = {
  provider: 'stripe',
  providerReference: 'sub_1',
  status: 'paid',
  organizationId: 'org-a',
  planCode: 'inicial',
  price: { amountCents: 79_900, currency: 'MXN' },
}

describe('confirmsActivation', () => {
  it('activa solo cuando el evento y la consulta al proveedor coinciden con lo esperado', () => {
    expect(confirmsActivation(event, lookup, expected)).toBe(true)
    expect(confirmsActivation({ ...event, type: 'subscription_renewed' }, lookup, expected)).toBe(
      true,
    )
  })

  it('no activa si el proveedor no confirma el pago', () => {
    for (const status of ['pending', 'failed', 'refunded', 'canceled'] as const) {
      expect(confirmsActivation(event, { ...lookup, status }, expected)).toBe(false)
    }
  })

  it('no activa con eventos que no son de pago', () => {
    for (const type of [
      'payment_failed',
      'subscription_canceled',
      'refunded',
      'dispute_opened',
    ] as const) {
      expect(confirmsActivation({ ...event, type }, lookup, expected)).toBe(false)
    }
  })

  it('no activa si cambian el negocio, el plan, el monto, la moneda, la referencia o el proveedor', () => {
    expect(confirmsActivation({ ...event, organizationId: 'org-b' }, lookup, expected)).toBe(false)
    expect(confirmsActivation(event, { ...lookup, organizationId: 'org-b' }, expected)).toBe(false)
    expect(confirmsActivation({ ...event, planCode: 'profesional' }, lookup, expected)).toBe(false)
    expect(confirmsActivation(event, { ...lookup, planCode: 'profesional' }, expected)).toBe(false)
    expect(
      confirmsActivation(
        { ...event, price: { amountCents: 100, currency: 'MXN' } },
        lookup,
        expected,
      ),
    ).toBe(false)
    expect(
      confirmsActivation(
        event,
        { ...lookup, price: { amountCents: 100, currency: 'MXN' } },
        expected,
      ),
    ).toBe(false)
    expect(confirmsActivation({ ...event, providerReference: 'sub_2' }, lookup, expected)).toBe(
      false,
    )
    expect(confirmsActivation(event, { ...lookup, provider: 'mercadopago' }, expected)).toBe(false)
  })

  it('el error de firma inválida tiene un mensaje en español', () => {
    expect(new WebhookVerificationError().message).toBe('La firma del webhook no es válida.')
  })
})
