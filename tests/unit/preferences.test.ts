import { afterEach, describe, expect, it } from 'vitest'

import { preferencesSchema, toPreferencesUpdate } from '@/features/settings/schemas'
import { MEXICAN_TIME_ZONES, timeZonePhrase } from '@/features/settings/time-zones'
import { dueState } from '@/features/tasks/rules'
import {
  businessTimeZone,
  DEFAULT_TIME_ZONE,
  fromDateTimeInputValue,
  isSupportedTimeZone,
  setBusinessTimeZone,
} from '@/lib/datetime'
import { formatDate, formatDateTime } from '@/lib/format'

afterEach(() => {
  setBusinessTimeZone(null)
})

describe('zona horaria del negocio', () => {
  it('por defecto es la de la Ciudad de México', () => {
    expect(businessTimeZone()).toBe('America/Mexico_City')
    expect(DEFAULT_TIME_ZONE).toBe('America/Mexico_City')
  })

  it('todas las zonas de la lista existen en el navegador y no se repiten', () => {
    for (const zone of MEXICAN_TIME_ZONES) expect(isSupportedTimeZone(zone.id)).toBe(true)
    expect(new Set(MEXICAN_TIME_ZONES.map((zone) => zone.id)).size).toBe(MEXICAN_TIME_ZONES.length)
  })

  it('una zona desconocida cae en la por defecto', () => {
    expect(setBusinessTimeZone('America/Atlantida')).toBe('America/Mexico_City')
    expect(setBusinessTimeZone(undefined)).toBe('America/Mexico_City')
  })

  it('las fechas se muestran en la zona del negocio', () => {
    // 2026-11-01 06:30 UTC: 1 de noviembre en CDMX, 31 de octubre en Tijuana.
    const instant = '2026-11-01T06:30:00Z'
    expect(formatDate(instant)).toBe('1 nov 2026')
    setBusinessTimeZone('America/Tijuana')
    expect(formatDate(instant)).toBe('31 oct 2026')
    expect(formatDateTime(instant)).toMatch(/^31 oct 2026, 11:30\sp\.\s?m\.$/)
  })

  it('lo que se captura se interpreta en la zona del negocio', () => {
    setBusinessTimeZone('America/Cancun')
    expect(fromDateTimeInputValue('2026-11-18T10:00')?.toISOString()).toBe(
      '2026-11-18T15:00:00.000Z',
    )
  })

  it('"vence hoy" depende del día en la zona del negocio', () => {
    const now = new Date('2026-11-18T05:30:00Z') // 23:30 del 17 en CDMX; 00:30 del 18 en Cancún
    const task = { status: 'pending' as const, due_at: '2026-11-18T20:00:00Z' }
    expect(dueState(task, now)).toBe('upcoming')
    setBusinessTimeZone('America/Cancun')
    expect(dueState(task, now)).toBe('today')
  })

  it('"hora de …" usa la ciudad de la zona', () => {
    expect(timeZonePhrase('America/Mexico_City')).toBe('hora de la Ciudad de México')
    expect(timeZonePhrase('America/Tijuana')).toBe('hora de Tijuana')
    expect(timeZonePhrase('Europe/Madrid')).toBe('hora de Europe/Madrid')
  })
})

describe('esquema de preferencias', () => {
  it('acepta de 0 a 365 días y convierte a número', () => {
    const ok = preferencesSchema.parse({ timezone: 'America/Tijuana', followUpDays: ' 5 ' })
    expect(toPreferencesUpdate(ok)).toEqual({
      timezone: 'America/Tijuana',
      follow_up_default_days: 5,
    })
    expect(
      preferencesSchema.safeParse({ timezone: 'America/Tijuana', followUpDays: '0' }).success,
    ).toBe(true)
  })

  it('rechaza días fuera de rango o que no son número, y la zona vacía', () => {
    const issue = (values: { timezone: string; followUpDays: string }) =>
      preferencesSchema.safeParse(values).error?.issues[0]?.message
    expect(issue({ timezone: 'America/Tijuana', followUpDays: '366' })).toBe(
      'El máximo es 365 días.',
    )
    expect(issue({ timezone: 'America/Tijuana', followUpDays: '-1' })).toBe(
      'Escribe un número de días, de 0 a 365.',
    )
    expect(issue({ timezone: 'America/Tijuana', followUpDays: 'tres' })).toBe(
      'Escribe un número de días, de 0 a 365.',
    )
    expect(issue({ timezone: '', followUpDays: '3' })).toBe('Elige la zona horaria del negocio.')
  })
})
