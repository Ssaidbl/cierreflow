import { describe, expect, it } from 'vitest'

import { leadErrorMessage } from '@/features/leads/errors'
import { replaceLeadInCache } from '@/features/leads/mutations'
import {
  applyStageChange,
  compareByFollowUp,
  isActiveLead,
  isFollowUpOverdue,
  isPendingLead,
  isRegisteredSale,
  stageTransition,
  type LeadState,
} from '@/features/leads/rules'
import {
  emptyLeadForm,
  leadFormSchema,
  toLeadFormValues,
  toLeadWrite,
} from '@/features/leads/schemas'
import { NotAvailableError } from '@/lib/errors'
import { formatCurrency, parseMoney } from '@/lib/format'

const NOW = new Date('2026-11-17T18:00:00.000Z')
const PAST = '2026-11-17T17:59:00.000Z'
const FUTURE = '2026-11-17T18:01:00.000Z'

const lead = (overrides: Partial<LeadState> = {}): LeadState => ({
  status: 'open',
  deleted_at: null,
  next_follow_up_at: FUTURE,
  ...overrides,
})

// Definiciones de CLAUDE.md: activa, pendiente, venta registrada.
describe('activa, pendiente y venta registrada', () => {
  it.each([
    ['abierta con seguimiento futuro', lead(), { active: true, pending: false, sale: false }],
    [
      'abierta con seguimiento vencido hace 1 minuto',
      lead({ next_follow_up_at: PAST }),
      { active: true, pending: true, sale: false },
    ],
    [
      'abierta sin fecha de seguimiento',
      lead({ next_follow_up_at: null }),
      { active: true, pending: true, sale: false },
    ],
    [
      'cotización enviada (etapa abierta) no es venta',
      lead({ status: 'open' }),
      { active: true, pending: false, sale: false },
    ],
    ['ganada', lead({ status: 'won' }), { active: false, pending: false, sale: true }],
    [
      'ganada con seguimiento vencido no es pendiente',
      lead({ status: 'won', next_follow_up_at: PAST }),
      { active: false, pending: false, sale: true },
    ],
    [
      'perdida sin seguimiento',
      lead({ status: 'lost', next_follow_up_at: null }),
      { active: false, pending: false, sale: false },
    ],
    [
      'abierta pero borrada',
      lead({ deleted_at: PAST, next_follow_up_at: null }),
      { active: false, pending: false, sale: false },
    ],
    [
      'ganada pero borrada no es venta',
      lead({ status: 'won', deleted_at: PAST }),
      { active: false, pending: false, sale: false },
    ],
    [
      'seguimiento exactamente ahora no está vencido',
      lead({ next_follow_up_at: NOW.toISOString() }),
      { active: true, pending: false, sale: false },
    ],
  ])('%s', (_, value, expected) => {
    expect(isActiveLead(value)).toBe(expected.active)
    expect(isPendingLead(value, NOW)).toBe(expected.pending)
    expect(isRegisteredSale(value)).toBe(expected.sale)
  })

  it('vencido solo aplica a una oportunidad activa con fecha pasada', () => {
    expect(isFollowUpOverdue(lead({ next_follow_up_at: PAST }), NOW)).toBe(true)
    expect(isFollowUpOverdue(lead({ next_follow_up_at: null }), NOW)).toBe(false)
    expect(isFollowUpOverdue(lead({ next_follow_up_at: PAST, status: 'lost' }), NOW)).toBe(false)
  })
})

const nuevo = { id: 'nuevo', stage_type: 'open' } as const
const contactado = { id: 'contactado', stage_type: 'open' } as const
const ganado = { id: 'ganado', stage_type: 'won' } as const
const perdido = { id: 'perdido', stage_type: 'lost' } as const

describe('transiciones de etapa', () => {
  it.each([
    [nuevo, nuevo, 'none'],
    [nuevo, contactado, 'move'],
    [contactado, nuevo, 'move'],
    [nuevo, ganado, 'win'],
    [nuevo, perdido, 'lose'],
    [ganado, perdido, 'lose'],
    [perdido, ganado, 'win'],
    [ganado, nuevo, 'reopen'],
    [perdido, contactado, 'reopen'],
  ] as const)('%o → %o = %s', (from, to, expected) => {
    expect(stageTransition(from, to)).toBe(expected)
  })

  const base = {
    id: 'l1',
    stage_id: 'nuevo',
    status: 'open' as const,
    closed_at: null as string | null,
    stage_changed_at: '2026-11-01T00:00:00.000Z',
    lost_reason: null as string | null,
  }

  it('a Ganado: status won, closed_at = ahora y sin motivo de pérdida', () => {
    const moved = applyStageChange(base, ganado, NOW, 'ignorado')
    expect(moved).toMatchObject({
      stage_id: 'ganado',
      status: 'won',
      closed_at: NOW.toISOString(),
      stage_changed_at: NOW.toISOString(),
      lost_reason: null,
    })
  })

  it('a Perdido: guarda el motivo (opcional) sin espacios de más', () => {
    expect(applyStageChange(base, perdido, NOW, '  Precio  ').lost_reason).toBe('Precio')
    expect(applyStageChange(base, perdido, NOW, '   ').lost_reason).toBeNull()
    expect(applyStageChange(base, perdido, NOW).status).toBe('lost')
  })

  it('reabrir limpia closed_at y el motivo', () => {
    const lost = {
      ...base,
      stage_id: 'perdido',
      status: 'lost' as const,
      closed_at: PAST,
      lost_reason: 'Precio',
    }
    expect(applyStageChange(lost, nuevo, NOW)).toMatchObject({
      status: 'open',
      closed_at: null,
      lost_reason: null,
    })
  })

  it('de Ganado a Perdido es un cierre nuevo (closed_at cambia)', () => {
    const won = { ...base, stage_id: 'ganado', status: 'won' as const, closed_at: PAST }
    expect(applyStageChange(won, perdido, NOW).closed_at).toBe(NOW.toISOString())
  })

  it('entre etapas abiertas no hay closed_at; la misma etapa no cambia nada', () => {
    expect(applyStageChange(base, contactado, NOW).closed_at).toBeNull()
    expect(applyStageChange(base, nuevo, NOW)).toBe(base)
  })
})

describe('orden del tablero por próximo seguimiento', () => {
  it('vencidas primero, después las próximas y al final las que no tienen fecha', () => {
    const items = [
      { id: 'sin-fecha', next_follow_up_at: null, created_at: '2026-11-01T00:00:00Z' },
      { id: 'proxima', next_follow_up_at: FUTURE, created_at: '2026-11-01T00:00:00Z' },
      { id: 'vencida', next_follow_up_at: PAST, created_at: '2026-11-02T00:00:00Z' },
      { id: 'sin-fecha-vieja', next_follow_up_at: null, created_at: '2026-10-01T00:00:00Z' },
    ]
    expect([...items].sort(compareByFollowUp).map((item) => item.id)).toEqual([
      'vencida',
      'proxima',
      'sin-fecha-vieja',
      'sin-fecha',
    ])
  })
})

describe('montos en MXN', () => {
  it('se muestran como $12,500.00 (es-MX)', () => {
    expect(formatCurrency(12500)).toBe('$12,500.00')
    expect(formatCurrency(0)).toBe('$0.00')
    expect(formatCurrency(1234567.5)).toBe('$1,234,567.50')
  })
  it.each([
    ['12500', 12500],
    ['12,500.50', 12500.5],
    ['$ 3,500', 3500],
    ['900.5', 900.5],
    ['0', 0],
  ])('"%s" → %d', (input, expected) => {
    expect(parseMoney(input)).toBe(expected)
  })
  it.each(['', 'abc', '-5', '12.345', '1,23', '12,50.00', '1.2.3'])(
    '"%s" no es un monto',
    (input) => {
      expect(parseMoney(input)).toBeNull()
    },
  )
})

const CONTACT = 'aaaaaaaa-0000-4000-8000-000000000001'
const STAGE = 'bbbbbbbb-0000-4000-8000-000000000001'

describe('leadFormSchema', () => {
  const valid = { ...emptyLeadForm, contactId: CONTACT, stageId: STAGE, title: 'Afinación' }

  it('pide contacto, servicio y etapa', () => {
    const result = leadFormSchema.safeParse(emptyLeadForm)
    expect(result.success).toBe(false)
    const fields = result.error?.issues.map((issue) => issue.path[0])
    expect(fields).toEqual(expect.arrayContaining(['contactId', 'title', 'stageId']))
    expect(leadFormSchema.safeParse(valid).success).toBe(true)
  })
  it('rechaza montos negativos o con más de dos decimales', () => {
    expect(leadFormSchema.safeParse({ ...valid, value: '-1' }).success).toBe(false)
    expect(leadFormSchema.safeParse({ ...valid, value: '1.999' }).success).toBe(false)
    expect(leadFormSchema.safeParse({ ...valid, value: '1,000,000,000,000' }).success).toBe(false)
    expect(leadFormSchema.safeParse({ ...valid, value: '12,500.00' }).success).toBe(true)
  })
  it('valida la fecha de seguimiento', () => {
    expect(leadFormSchema.safeParse({ ...valid, nextFollowUp: '2026-02-31T10:00' }).success).toBe(
      false,
    )
    expect(leadFormSchema.safeParse({ ...valid, nextFollowUp: '2026-11-20T10:00' }).success).toBe(
      true,
    )
  })
  it('toLeadWrite: número, nulos, hora de CDMX y motivo solo si la etapa es perdida', () => {
    const values = {
      ...valid,
      value: '12,500.50',
      nextFollowUp: '2026-11-20T10:00',
      lostReason: 'Caro',
    }
    expect(toLeadWrite(values, false)).toEqual({
      contact_id: CONTACT,
      stage_id: STAGE,
      title: 'Afinación',
      value: 12500.5,
      next_follow_up_at: '2026-11-20T16:00:00.000Z',
      owner_id: null,
      lost_reason: null,
    })
    expect(toLeadWrite(values, true).lost_reason).toBe('Caro')
    expect(toLeadWrite({ ...valid }, false)).toMatchObject({ value: 0, next_follow_up_at: null })
  })
  it('toLeadFormValues regresa los datos guardados al formulario', () => {
    expect(
      toLeadFormValues({
        contact_id: CONTACT,
        stage_id: STAGE,
        title: 'Afinación',
        value: 12500.5,
        next_follow_up_at: '2026-11-20T16:00:00.000Z',
        owner_id: null,
        lost_reason: null,
      }),
    ).toEqual({ ...valid, value: '12500.50', nextFollowUp: '2026-11-20T10:00' })
  })
})

describe('leadErrorMessage', () => {
  it('traduce las FK y deja pasar los mensajes propios de la base', () => {
    expect(
      leadErrorMessage({
        code: '23503',
        message: 'violates foreign key constraint "leads_owner_fk"',
      }),
    ).toBe('La persona responsable ya no es parte de tu equipo. Elige a alguien más.')
    expect(
      leadErrorMessage({
        code: '23503',
        message: 'violates foreign key constraint "leads_stage_fk"',
      }),
    ).toContain('Esa etapa ya no existe')
    const own =
      'Tu plan permite hasta 200 oportunidades activas. Cierra (como ganada o perdida) o elimina alguna para agregar otra.'
    expect(leadErrorMessage({ code: 'P0001', message: own })).toBe(own)
    expect(
      leadErrorMessage({ code: '42501', message: 'new row violates row-level security' }),
    ).toBe('No tienes permiso para hacer esto.')
    expect(leadErrorMessage(new NotAvailableError('Esta oportunidad ya no está disponible.'))).toBe(
      'Esta oportunidad ya no está disponible.',
    )
  })
})

describe('actualización optimista: replaceLeadInCache', () => {
  const base = {
    id: 'l1',
    organization_id: 'o',
    contact_id: 'c',
    pipeline_id: 'p',
    stage_id: 'nuevo',
    title: 'Afinación',
    value: 0,
    next_follow_up_at: null,
    owner_id: null,
    status: 'open' as const,
    stage_changed_at: PAST,
    closed_at: null,
    lost_reason: null,
    created_by: null,
    created_at: PAST,
    updated_at: PAST,
    deleted_at: null,
    deleted_by: null,
    contact_name: 'Ana',
    contact_company: null,
    contact_phone: null,
    contact_first_name: 'Ana',
  }
  const other = { ...base, id: 'l2' }
  const moved = {
    ...base,
    stage_id: 'ganado',
    status: 'won' as const,
    closed_at: NOW.toISOString(),
  }

  it('reemplaza en el tablero, la lista paginada y la ficha', () => {
    expect(replaceLeadInCache([base, other], moved)).toEqual([moved, other])
    expect(replaceLeadInCache({ leads: [base], total: 1, outOfRange: false }, moved)).toEqual({
      leads: [moved],
      total: 1,
      outOfRange: false,
    })
    expect(replaceLeadInCache(base, moved)).toBe(moved)
    expect(replaceLeadInCache(other, moved)).toBe(other)
  })

  it('deja igual cualquier otro dato guardado bajo la misma clave (no falla)', () => {
    for (const value of [
      5,
      'texto',
      null,
      undefined,
      { total: 3 },
      [1, 2],
      { leads: 'no es lista' },
    ]) {
      expect(replaceLeadInCache(value, moved)).toEqual(value)
    }
  })
})
