import { describe, expect, it } from 'vitest'

import { activityFormSchema, toActivityWrite } from '@/features/activities/schemas'
import {
  defaultFollowUpInputValue,
  fromDateTimeInputValue,
  toDateTimeInputValue,
} from '@/lib/datetime'

// México no tiene horario de verano desde 2022: CDMX es UTC−6 todo el año.
describe('fechas en la zona del negocio (America/Mexico_City)', () => {
  it('el texto de un datetime-local se interpreta en CDMX, no en la zona del navegador', () => {
    expect(fromDateTimeInputValue('2026-11-17T10:30')?.toISOString()).toBe(
      '2026-11-17T16:30:00.000Z',
    )
    expect(fromDateTimeInputValue('2026-07-01T00:00')?.toISOString()).toBe(
      '2026-07-01T06:00:00.000Z',
    )
  })
  it('y de regreso', () => {
    expect(toDateTimeInputValue(new Date('2026-11-18T05:59:00Z'))).toBe('2026-11-17T23:59')
    expect(toDateTimeInputValue(new Date('2026-11-18T06:00:00Z'))).toBe('2026-11-18T00:00')
  })
  it('otras zonas también funcionan (incluido el cambio de horario)', () => {
    // Nueva York cambia a horario de verano el 8 de marzo de 2026.
    expect(fromDateTimeInputValue('2026-03-07T12:00', 'America/New_York')?.toISOString()).toBe(
      '2026-03-07T17:00:00.000Z',
    )
    expect(fromDateTimeInputValue('2026-03-09T12:00', 'America/New_York')?.toISOString()).toBe(
      '2026-03-09T16:00:00.000Z',
    )
  })
  it.each(['', '2026-02-31T10:00', '2026-11-17 10:00', '2026-13-01T10:00', 'mañana'])(
    '"%s" no es una fecha válida',
    (value) => {
      expect(fromDateTimeInputValue(value)).toBeNull()
    },
  )
  it('propone el seguimiento a las 10:00 dentro de N días (día de CDMX)', () => {
    // 23:30 del 17 en CDMX ya es 18 en UTC: cuenta desde el 17.
    expect(defaultFollowUpInputValue(3, new Date('2026-11-18T05:30:00Z'))).toBe('2026-11-20T10:00')
    expect(defaultFollowUpInputValue(0, new Date('2026-12-31T20:00:00Z'))).toBe('2026-12-31T10:00')
    expect(defaultFollowUpInputValue(1, new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01T10:00')
  })
})

describe('activityFormSchema', () => {
  const now = toDateTimeInputValue(new Date())
  it('una nota necesita texto; una llamada no', () => {
    expect(
      activityFormSchema.safeParse({ type: 'note', body: '  ', occurredAt: now }).success,
    ).toBe(false)
    expect(activityFormSchema.safeParse({ type: 'call', body: '', occurredAt: now }).success).toBe(
      true,
    )
  })
  it('no permite crear cambios de etapa a mano', () => {
    expect(
      activityFormSchema.safeParse({ type: 'stage_change', body: 'x', occurredAt: now }).success,
    ).toBe(false)
  })
  it('respeta el límite de 5000 caracteres', () => {
    expect(
      activityFormSchema.safeParse({ type: 'call', body: 'x'.repeat(5001), occurredAt: now })
        .success,
    ).toBe(false)
  })
  it('acepta una fecha real pasada y rechaza fechas futuras o vacías', () => {
    const yesterday = toDateTimeInputValue(new Date(Date.now() - 86_400_000))
    const tomorrow = toDateTimeInputValue(new Date(Date.now() + 86_400_000))
    expect(
      activityFormSchema.safeParse({ type: 'call', body: '', occurredAt: yesterday }).success,
    ).toBe(true)
    const future = activityFormSchema.safeParse({ type: 'call', body: '', occurredAt: tomorrow })
    expect(future.error?.issues[0]?.message).toBe('La fecha no puede estar en el futuro.')
    expect(activityFormSchema.safeParse({ type: 'call', body: '', occurredAt: '' }).success).toBe(
      false,
    )
    expect(
      activityFormSchema.safeParse({ type: 'call', body: '', occurredAt: '1999-12-31T10:00' })
        .success,
    ).toBe(false)
  })
  it('toActivityWrite convierte la fecha a ISO y el texto vacío a null', () => {
    expect(toActivityWrite({ type: 'call', body: '', occurredAt: '2026-11-16T09:15' })).toEqual({
      type: 'call',
      body: null,
      occurred_at: '2026-11-16T15:15:00.000Z',
    })
  })
})
