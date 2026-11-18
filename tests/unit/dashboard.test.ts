import { describe, expect, it } from 'vitest'

import { DASHBOARD_PERIODS, isDashboardPeriod } from '@/features/dashboard/catalogs'
import {
  activityTitle,
  closeRateLabel,
  gettingStartedSteps,
  isBrandNew,
  periodLabel,
  shareOf,
} from '@/features/dashboard/rules'

describe('panel de Inicio', () => {
  it('los periodos de la URL corresponden a los códigos de dashboard_summary', () => {
    expect(Object.values(DASHBOARD_PERIODS).map((item) => item.code)).toEqual([
      'this_month',
      'last_month',
      'last_90_days',
    ])
    expect(isDashboardPeriod('mes-pasado')).toBe(true)
    expect(isDashboardPeriod('this_month')).toBe(false)
    expect(isDashboardPeriod(null)).toBe(false)
  })

  it('el fin del periodo es exclusivo: se muestra el último día completo, en hora de CDMX', () => {
    expect(periodLabel('2026-11-01T06:00:00Z', '2026-12-01T06:00:00Z')).toBe(
      '1 nov 2026 – 30 nov 2026',
    )
    expect(periodLabel('2026-08-20T06:00:00Z', '2026-11-18T06:00:00Z')).toBe(
      '20 ago 2026 – 17 nov 2026',
    )
  })

  it('tasa de cierre: porcentaje, o "Sin cierres" si no hubo ganadas ni perdidas', () => {
    expect(closeRateLabel(0.5).replace(/\s/g, ' ')).toMatch(/^50 ?%$/)
    expect(closeRateLabel(0.6667).replace(/\s/g, ' ')).toMatch(/^67 ?%$/)
    expect(closeRateLabel(null)).toBe('Sin cierres')
  })

  it('las barras son proporcionales a la etapa con más valor', () => {
    expect(shareOf(2500, [1000, 2500, 0])).toBe(1)
    expect(shareOf(1000, [1000, 2500, 0])).toBe(0.4)
    expect(shareOf(0, [0, 0])).toBe(0)
  })

  it('describe la actividad: tipo manual o cambio de etapa', () => {
    expect(activityTitle('call', {})).toBe('Llamada')
    expect(activityTitle('stage_change', { to_stage_name: 'Ganado', to_stage_type: 'won' })).toBe(
      'Ganó la venta (Ganado)',
    )
    expect(activityTitle('stage_change', { to_stage_name: 'Perdido', to_stage_type: 'lost' })).toBe(
      'Marcó como perdida (Perdido)',
    )
    expect(
      activityTitle('stage_change', { to_stage_name: 'Contactado', to_stage_type: 'open' }),
    ).toBe('Movió a Contactado')
  })

  it('negocio nuevo: pasos para empezar hasta la primera venta', () => {
    const fresh = { totalContacts: 0, totalLeads: 0, hasWon: false }
    expect(isBrandNew(fresh)).toBe(true)
    expect(gettingStartedSteps(fresh).map((step) => step.done)).toEqual([false, false, false])
    const halfway = { totalContacts: 2, totalLeads: 1, hasWon: false }
    expect(isBrandNew(halfway)).toBe(false)
    expect(gettingStartedSteps(halfway).map((step) => step.done)).toEqual([true, true, false])
  })
})
