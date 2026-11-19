import { describe, expect, it } from 'vitest'

import {
  appliedTemplateMessage,
  blockedStages,
  missingSectorMessages,
  previewSectorTemplate,
  stageKey,
  stagesSummary,
  type TemplateStage,
} from '@/features/sectors/template-preview'

// Mismas reglas que public.apply_sector_template (migración 20261119100000_pilot_capture_whatsapp_sectors.sql).

const BARBERSHOP = ['Nuevo', 'Cita agendada', 'Cita confirmada']
const AUTO_REPAIR = ['Nuevo', 'Diagnóstico', 'Cotización enviada', 'Autorizado', 'En reparación']

/** Embudo con las etapas abiertas en orden y al final Ganado y Perdido. */
function pipeline(
  open: string[],
  closed: [string, string] = ['Ganado', 'Perdido'],
): TemplateStage[] {
  return [
    ...open.map((name, position) => ({ id: `s${position}`, name, stage_type: 'open', position })),
    { id: 'won', name: closed[0], stage_type: 'won', position: open.length },
    { id: 'lost', name: closed[1], stage_type: 'lost', position: open.length + 1 },
  ]
}

const names = (stages: TemplateStage[]) => stages.map((stage) => stage.name)

describe('previewSectorTemplate', () => {
  it('embudo por defecto → Barbería: conserva, quita y agrega', () => {
    const preview = previewSectorTemplate(
      pipeline(['Nuevo', 'Contactado', 'Cotización enviada', 'Negociación']),
      BARBERSHOP,
    )
    expect(names(preview.kept)).toEqual(['Nuevo'])
    expect(names(preview.removed)).toEqual(['Contactado', 'Cotización enviada', 'Negociación'])
    expect(preview.added).toEqual(['Cita agendada', 'Cita confirmada'])
    expect(preview.result).toEqual(['Nuevo', 'Cita agendada', 'Cita confirmada'])
    expect(preview.unchanged).toBe(false)
  })

  it('Taller automotriz → Barbería (el caso de la prueba E2E)', () => {
    const preview = previewSectorTemplate(pipeline(AUTO_REPAIR), BARBERSHOP)
    expect(names(preview.kept)).toEqual(['Nuevo'])
    expect(names(preview.removed)).toEqual([
      'Diagnóstico',
      'Cotización enviada',
      'Autorizado',
      'En reparación',
    ])
    expect(preview.added).toEqual(['Cita agendada', 'Cita confirmada'])
  })

  it('compara sin importar mayúsculas ni espacios a los lados, y conserva el nombre actual', () => {
    const preview = previewSectorTemplate(
      pipeline(['NUEVO', 'cotización ENVIADA', '  Diagnóstico ']),
      AUTO_REPAIR,
    )
    expect(names(preview.kept)).toEqual(['NUEVO', 'cotización ENVIADA', '  Diagnóstico '])
    expect(preview.removed).toEqual([])
    expect(preview.added).toEqual(['Autorizado', 'En reparación'])
    // Las conservadas toman el lugar de su nombre en el giro, con el nombre que ya tenían.
    expect(preview.result).toEqual([
      'NUEVO',
      '  Diagnóstico ',
      'cotización ENVIADA',
      'Autorizado',
      'En reparación',
    ])
  })

  it('como trim() de Postgres, solo quita espacios: un tabulador hace que el nombre sea otro', () => {
    expect(stageKey('  Cita Agendada  ')).toBe('cita agendada')
    expect(stageKey('\tNuevo')).toBe('\tnuevo')
    const preview = previewSectorTemplate(pipeline(['\tNuevo']), BARBERSHOP)
    expect(names(preview.removed)).toEqual(['\tNuevo'])
    expect(preview.added).toEqual(BARBERSHOP)
  })

  it('con dos etapas del mismo nombre gana la primera por posición; la otra se quita', () => {
    // Desordenadas a propósito: cuenta la posición, no el orden del arreglo.
    const stages: TemplateStage[] = [
      { id: 'b', name: 'nuevo', stage_type: 'open', position: 3 },
      { id: 'won', name: 'Ganado', stage_type: 'won', position: 4 },
      { id: 'a', name: 'Nuevo', stage_type: 'open', position: 0 },
      { id: 'c', name: 'Cita agendada', stage_type: 'open', position: 1 },
      { id: 'lost', name: 'Perdido', stage_type: 'lost', position: 5 },
    ]
    const preview = previewSectorTemplate(stages, BARBERSHOP)
    expect(preview.kept.map((stage) => stage.id)).toEqual(['a', 'c'])
    expect(preview.removed.map((stage) => stage.id)).toEqual(['b'])
    expect(preview.added).toEqual(['Cita confirmada'])
  })

  it('un nombre repetido en el giro se agrega una sola vez', () => {
    const preview = previewSectorTemplate(pipeline(['Nuevo']), ['Nuevo', 'Visita', ' visita '])
    expect(preview.added).toEqual(['Visita'])
    expect(preview.result).toEqual(['Nuevo', 'Visita'])
  })

  it('ya aplicada: no cambia nada', () => {
    const preview = previewSectorTemplate(pipeline(BARBERSHOP), BARBERSHOP)
    expect(preview.added).toEqual([])
    expect(preview.removed).toEqual([])
    expect(names(preview.kept)).toEqual(BARBERSHOP)
    expect(preview.reordered).toBe(false)
    expect(preview.unchanged).toBe(true)
  })

  it('las mismas etapas en otro orden: solo se reordenan', () => {
    const preview = previewSectorTemplate(
      pipeline(['Cita confirmada', 'Nuevo', 'Cita agendada']),
      BARBERSHOP,
    )
    expect(preview.added).toEqual([])
    expect(preview.removed).toEqual([])
    expect(preview.reordered).toBe(true)
    expect(preview.unchanged).toBe(false)
    expect(preview.result).toEqual(BARBERSHOP)
  })

  it('Ganado y Perdido no se conservan, no se quitan ni cuentan, aunque se llamen distinto', () => {
    const preview = previewSectorTemplate(
      pipeline(['Nuevo', 'Contactado'], ['Vendido', 'No se vendió']),
      BARBERSHOP,
    )
    const ids = [...preview.kept, ...preview.removed].map((stage) => stage.id)
    expect(ids).not.toContain('won')
    expect(ids).not.toContain('lost')
    expect(names(preview.removed)).toEqual(['Contactado'])
    expect(preview.added).toEqual(['Cita agendada', 'Cita confirmada'])
  })
})

describe('blockedStages', () => {
  it('solo las etapas que se quitan y tienen oportunidades (con la papelera), con su número', () => {
    const preview = previewSectorTemplate(
      pipeline(['Nuevo', 'Contactado', 'Cotización enviada', 'Negociación']),
      BARBERSHOP,
    )
    // s0 = Nuevo (se conserva), s1 = Contactado, s2 = Cotización enviada, s3 = Negociación.
    const blocked = blockedStages(preview.removed, { s0: 4, s1: 1, s2: 0, s3: 2, won: 7 })
    expect(blocked.map(({ stage, leads }) => [stage.name, leads])).toEqual([
      ['Contactado', 1],
      ['Negociación', 2],
    ])
    expect(blockedStages(preview.removed, {})).toEqual([])
  })
})

describe('missingSectorMessages', () => {
  const sector = [
    { template_key: 'first_contact', name: 'Primer contacto' },
    { template_key: 'quote_follow_up', name: 'Seguimiento de cotización' },
    { template_key: 'thanks', name: 'Agradecimiento' },
  ]

  it('negocio sin mensajes: faltan todos', () => {
    expect(missingSectorMessages(sector, [])).toEqual(sector)
  })

  it('se omite el que choca por tipo o por nombre (sin importar mayúsculas)', () => {
    const missing = missingSectorMessages(sector, [
      // Mismo tipo con otro nombre (p. ej. el de otro giro).
      { template_key: 'first_contact', name: 'Hola' },
      // Hecho a mano con el mismo nombre.
      { template_key: null, name: 'AGRADECIMIENTO' },
    ])
    expect(missing.map((message) => message.template_key)).toEqual(['quote_follow_up'])
  })

  it('con los cinco tipos de otro giro, no falta ninguno', () => {
    const other = sector.map((message) => ({ ...message, name: `${message.name} (taller)` }))
    expect(missingSectorMessages(sector, other)).toEqual([])
  })
})

describe('appliedTemplateMessage', () => {
  it('resume lo que hizo la base', () => {
    expect(
      appliedTemplateMessage('Barbería', {
        added: ['Cita agendada', 'Cita confirmada'],
        removed: ['A', 'B', 'C'],
        templates_added: 5,
      }),
    ).toBe('Aplicamos la plantilla de Barbería: 2 etapas nuevas, 3 quitadas, 5 mensajes nuevos.')
    expect(
      appliedTemplateMessage('Gimnasio', { added: ['X'], removed: [], templates_added: 1 }),
    ).toBe('Aplicamos la plantilla de Gimnasio: 1 etapa nueva, 1 mensaje nuevo.')
    expect(
      appliedTemplateMessage('Agencia', { added: [], removed: ['X'], templates_added: 0 }),
    ).toBe('Aplicamos la plantilla de Agencia: 1 etapa quitada.')
    expect(appliedTemplateMessage('Agencia', { added: [], removed: [], templates_added: 0 })).toBe(
      'Aplicamos la plantilla de Agencia: tus etapas quedaron en el orden de tu giro.',
    )
  })
})

describe('stagesSummary', () => {
  it('etapas abiertas y al final las cerradas', () => {
    expect(stagesSummary(BARBERSHOP)).toBe(
      'Nuevo → Cita agendada → Cita confirmada → Ganado / Perdido',
    )
    expect(stagesSummary(['Nuevo'], ['Vendido', 'No se vendió'])).toBe(
      'Nuevo → Vendido / No se vendió',
    )
  })
})
