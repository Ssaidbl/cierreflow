import { describe, expect, it } from 'vitest'

import {
  billingState,
  describePlanPrice,
  planStatusBadge,
  type PlanPricing,
} from '@/features/settings/billing'
import { addCalendarDays, addCalendarMonths, parseCalendarDay } from '@/lib/datetime'
import { formatCalendarDate } from '@/lib/format'

// Plan Fundador (2026-11-19): "Plan y uso" y el aviso de pago vencido. Los días ("pagado hasta") son días de
// calendario: nunca se recorren por la zona horaria.

const MX = 'America/Mexico_City'

const fundador: PlanPricing = {
  priceMonthly: 699,
  setupFee: 990,
  priceLockMonths: 12,
  priceMonthlyAfterLock: 799,
}
const free: PlanPricing = {
  priceMonthly: 0,
  setupFee: 0,
  priceLockMonths: null,
  priceMonthlyAfterLock: null,
}

describe('días de calendario', () => {
  it('se escriben en español sin cambiar de día', () => {
    expect(formatCalendarDate('2026-12-19')).toBe('19 de diciembre de 2026')
    expect(formatCalendarDate('2027-01-01')).toBe('1 de enero de 2027')
    expect(formatCalendarDate('no es fecha')).toBe('no es fecha')
  })

  it('solo aceptan días que existen', () => {
    expect(parseCalendarDay('2028-02-29')).not.toBeNull()
    expect(parseCalendarDay('2027-02-29')).toBeNull()
    expect(parseCalendarDay('2026-13-01')).toBeNull()
    expect(parseCalendarDay('2026-12-19T00:00:00Z')).toBeNull()
  })

  it('suman días y meses (el día 31 pasa al último día del mes)', () => {
    expect(addCalendarDays('2026-12-19', 30)).toBe('2027-01-18')
    expect(addCalendarDays('2026-12-19', -3)).toBe('2026-12-16')
    expect(addCalendarMonths('2026-12-19', 1)).toBe('2027-01-19')
    expect(addCalendarMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addCalendarMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(addCalendarMonths('2026-11-19', 12)).toBe('2027-11-19')
    expect(() => addCalendarDays('2026-02-30', 1)).toThrow(RangeError)
  })
})

describe('estado del pago', () => {
  const active = { status: 'active', paidUntil: '2026-12-19', cancelAt: null }

  it('al corriente hasta el último día pagado (incluido); vencido desde el día siguiente', () => {
    expect(billingState(active, '2026-12-19', MX)).toEqual({ kind: 'current' })
    expect(billingState(active, '2026-12-20', MX)).toEqual({
      kind: 'overdue',
      paidUntil: '2026-12-19',
    })
    expect(billingState({ ...active, paidUntil: null }, '2030-01-01', MX)).toEqual({
      kind: 'current',
    })
  })

  it('cancelado: servicio hasta "pagado hasta" y 30 días más para exportar', () => {
    const canceled = {
      status: 'canceled',
      paidUntil: '2026-12-19',
      cancelAt: '2026-12-20T06:00:00Z',
    }
    expect(billingState(canceled, '2026-12-01', MX)).toEqual({
      kind: 'canceled',
      serviceEndsOn: '2026-12-19',
      exportUntil: '2027-01-18',
      ended: false,
      exportEnded: false,
    })
    expect(billingState(canceled, '2026-12-20', MX)).toMatchObject({
      ended: true,
      exportEnded: false,
    })
    expect(billingState(canceled, '2027-01-19', MX)).toMatchObject({
      ended: true,
      exportEnded: true,
    })
  })

  it('cancelado por falta de pago: el servicio terminó el día de la cancelación, no en la fecha vencida', () => {
    // "pagado hasta" venció el 4 de noviembre y se canceló el 19: cancel_at es el 20 a las 00:00 (CDMX).
    const canceled = {
      status: 'canceled',
      paidUntil: '2026-11-04',
      cancelAt: '2026-11-20T06:00:00Z',
    }
    expect(billingState(canceled, '2026-11-19', MX)).toEqual({
      kind: 'canceled',
      serviceEndsOn: '2026-11-19',
      exportUntil: '2026-12-19',
      ended: false,
      exportEnded: false,
    })
  })

  it('cancelado sin cobro: el último día es el anterior a cancel_at, en la zona del negocio', () => {
    // 2026-11-20 00:00 en la Ciudad de México = 06:00 UTC.
    const canceled = { status: 'canceled', paidUntil: null, cancelAt: '2026-11-20T06:00:00Z' }
    expect(billingState(canceled, '2026-11-19', MX)).toMatchObject({
      serviceEndsOn: '2026-11-19',
      exportUntil: '2026-12-19',
      ended: false,
    })
  })

  it('etiqueta del estado', () => {
    expect(planStatusBadge('active', { kind: 'current' })).toEqual({
      label: 'Activo',
      variant: 'success',
    })
    expect(planStatusBadge('active', { kind: 'overdue', paidUntil: '2026-12-19' }).label).toBe(
      'Pago vencido',
    )
    expect(
      planStatusBadge('canceled', {
        kind: 'canceled',
        serviceEndsOn: null,
        exportUntil: null,
        ended: false,
        exportEnded: false,
      }).label,
    ).toBe('Cancelado')
  })
})

describe('precio del plan', () => {
  it('plan gratuito: sin costo', () => {
    expect(describePlanPrice(free, '2026-11-19', '2026-11-19')).toEqual(['Sin costo.'])
  })

  it('Fundador: mensualidad más IVA, precio fijo 12 meses desde el alta y puesta en marcha', () => {
    expect(describePlanPrice(fundador, '2026-11-19', '2027-11-18')).toEqual([
      '$699.00 MXN al mes, más IVA.',
      'Precio fijo durante 12 meses desde tu alta (19 de noviembre de 2026); después, $799.00 MXN al mes, más IVA.',
      'Puesta en marcha: $990.00 MXN (pago único, más IVA).',
    ])
  })

  it('al terminar el precio fijo, el precio vigente es el posterior', () => {
    expect(describePlanPrice(fundador, '2026-11-19', '2027-11-19')).toEqual([
      '$799.00 MXN al mes, más IVA.',
      'Tu precio fijo de 12 meses desde tu alta (19 de noviembre de 2026) terminó el 18 de noviembre de 2027.',
      'Puesta en marcha: $990.00 MXN (pago único, más IVA).',
    ])
  })

  it('sin precio fijo ni puesta en marcha', () => {
    expect(
      describePlanPrice(
        { priceMonthly: 1200, setupFee: 0, priceLockMonths: null, priceMonthlyAfterLock: null },
        '2026-11-19',
        '2026-11-19',
      ),
    ).toEqual(['$1,200.00 MXN al mes, más IVA.'])
  })
})
