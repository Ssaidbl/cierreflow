import { describe, expect, it } from 'vitest'

import { canReceivePush, depositFormSchema, effectiveStatus } from '@/features/payments/rules'

describe('cobro del anticipo: reglas', () => {
  const schema = depositFormSchema({ leadValue: 3500, maxAmount: 500 })
  const errorFor = (amount: string) => {
    const result = schema.safeParse({ amount, method: 'push' })
    return result.success ? null : result.error.issues[0]?.message
  }

  it('acepta un monto dentro del valor de la oportunidad y del tope', () => {
    expect(errorFor('350')).toBeNull()
    expect(errorFor('$ 500.00')).toBeNull()
    expect(errorFor('0.01')).toBeNull()
  })

  it('rechaza vacío, cero, texto y más de dos decimales', () => {
    for (const amount of ['', '0', 'mucho', '-5', '10.999']) {
      expect(errorFor(amount)).toBe('Escribe el monto del anticipo, por ejemplo 1,500.00.')
    }
  })

  it('rechaza más que el valor de la oportunidad o que el tope por cobro', () => {
    expect(errorFor('3,500.01')).toContain('no puede ser mayor que el valor de la oportunidad')
    expect(errorFor('500.01')).toBe('Por ahora el monto máximo por cobro es de $500.00.')
    expect(
      depositFormSchema({ leadValue: 3500, maxAmount: 0.01 }).safeParse({
        amount: '0.02',
        method: 'qr',
      }).success,
    ).toBe(false)
  })

  it('exige una forma de cobro válida', () => {
    expect(schema.safeParse({ amount: '100', method: 'tarjeta' }).success).toBe(false)
  })

  it('la solicitud al celular solo aplica a celulares de México', () => {
    expect(canReceivePush('+525511110002')).toBe(true)
    expect(canReceivePush('+14155550100')).toBe(false)
    expect(canReceivePush('5511110002')).toBe(false)
    expect(canReceivePush(null)).toBe(false)
  })

  it('una solicitud sin pagar se muestra vencida al pasar su vigencia; una pagada no', () => {
    const now = Date.parse('2026-12-04T12:00:00Z')
    const past = '2026-12-04T11:59:00Z'
    const future = '2026-12-04T12:05:00Z'
    expect(effectiveStatus({ status: 'pending', expires_at: future }, now)).toBe('pending')
    expect(effectiveStatus({ status: 'pending', expires_at: past }, now)).toBe('expired')
    expect(effectiveStatus({ status: 'draft', expires_at: past }, now)).toBe('expired')
    expect(effectiveStatus({ status: 'sending', expires_at: past }, now)).toBe('expired')
    expect(effectiveStatus({ status: 'paid', expires_at: past }, now)).toBe('paid')
    expect(effectiveStatus({ status: 'failed', expires_at: past }, now)).toBe('failed')
  })
})
