import { describe, expect, it } from 'vitest'

import {
  appliedTemplateMessage,
  blockedStages,
  clashingClosedStages,
  closedStageClashMessage,
  previewSectorMessages,
  previewSectorTemplate,
  stageKey,
  stagesSummary,
  type OrgMessageRef,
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

describe('clashingClosedStages', () => {
  it('Ganado que se llama como una etapa del giro bloquea la plantilla, con el mensaje de la base', () => {
    const stages = pipeline(['Nuevo', 'Contactado'], ['Cita agendada', 'Perdido'])
    const clashes = clashingClosedStages(stages, BARBERSHOP)
    expect(clashes.map((stage) => stage.id)).toEqual(['won'])
    expect(closedStageClashMessage(clashes)).toBe(
      'Tu etapa de ventas ganadas se llama "Cita agendada", igual que una etapa de tu giro.',
    )
  })

  it('Ganado y Perdido a la vez, sin importar mayúsculas ni espacios, unidos con "y"', () => {
    const clashes = clashingClosedStages(
      pipeline(['Nuevo'], ['  cita CONFIRMADA ', 'Cita agendada']),
      BARBERSHOP,
    )
    expect(clashes.map((stage) => stage.stage_type)).toEqual(['won', 'lost'])
    expect(closedStageClashMessage(clashes)).toBe(
      'Tu etapa de ventas ganadas se llama "  cita CONFIRMADA " y tu etapa de ventas perdidas se llama "Cita agendada", igual que una etapa de tu giro.',
    )
  })

  it('con otros nombres (o una etapa abierta con el nombre del giro) no hay choque', () => {
    expect(clashingClosedStages(pipeline(['Cita agendada']), BARBERSHOP)).toEqual([])
    expect(clashingClosedStages(pipeline(['Nuevo'], ['\tNuevo', 'Perdido']), BARBERSHOP)).toEqual(
      [],
    )
  })
})

describe('previewSectorMessages', () => {
  // Como sector_message_templates (sort_order 1..5).
  const message = (template_key: string, name: string, sort_order: number) => ({
    template_key,
    name,
    sort_order,
  })
  const BARBERSHOP_MESSAGES = [
    message('first_contact', 'Primer contacto', 1),
    message('quote_follow_up', 'Seguimiento de cotización', 2),
    message('appointment_reminder', 'Recordatorio de cita', 3),
    message('reactivation', 'Reactivar cliente', 4),
    message('thanks', 'Agradecimiento', 5),
  ]
  const AUTO_REPAIR_MESSAGES: OrgMessageRef[] = [
    { template_key: 'first_contact', name: 'Primer contacto', source_sector: 'auto_repair' },
    {
      template_key: 'quote_follow_up',
      name: 'Seguimiento de cotización',
      source_sector: 'auto_repair',
    },
    {
      template_key: 'appointment_reminder',
      name: 'Recordatorio de servicio',
      source_sector: 'auto_repair',
    },
    { template_key: 'reactivation', name: 'Reactivar cliente', source_sector: 'auto_repair' },
    { template_key: 'thanks', name: 'Agradecimiento', source_sector: 'auto_repair' },
  ]
  const handMade = (count: number): OrgMessageRef[] =>
    Array.from({ length: count }, (_, index) => ({
      template_key: null,
      name: `Mensaje ${index + 1}`,
      source_sector: null,
    }))
  const barbershop = (current: OrgMessageRef[], sectorMessages = BARBERSHOP_MESSAGES) =>
    previewSectorMessages({
      sectorCode: 'barbershop',
      sectorName: 'Barbería',
      sectorMessages,
      current,
    })

  it('negocio sin mensajes: se agregan todos con su nombre, en orden', () => {
    const preview = barbershop([])
    expect(preview.added.map((item) => item.name)).toEqual(BARBERSHOP_MESSAGES.map((m) => m.name))
    expect(preview.added.every((item) => !item.renamed)).toBe(true)
    expect(preview.overLimit).toEqual([])
    expect(preview.nameTaken).toEqual([])
    expect(preview.missing).toBe(5)
  })

  it('después de cambiar de giro (Taller → Barbería): se agregan los 5; si el nombre existe, con el giro', () => {
    const preview = barbershop(AUTO_REPAIR_MESSAGES)
    expect(preview.added.map((item) => [item.name, item.renamed])).toEqual([
      ['Primer contacto (Barbería)', true],
      ['Seguimiento de cotización (Barbería)', true],
      ['Recordatorio de cita', false],
      ['Reactivar cliente (Barbería)', true],
      ['Agradecimiento (Barbería)', true],
    ])
    expect(preview.missing).toBe(5)
    expect(preview.overLimit).toEqual([])
  })

  it('el nombre se compara sin importar mayúsculas y se corta en 60 caracteres', () => {
    const long = 'Mensaje con un nombre muy largo para la barbería del barrio'
    expect(Array.from(long).length).toBeLessThanOrEqual(60)
    const preview = barbershop(
      [{ template_key: null, name: long.toUpperCase(), source_sector: null }],
      [message('thanks', long, 1)],
    )
    const expected = Array.from(`${long} (Barbería)`).slice(0, 60).join('')
    expect(preview.added.map((item) => item.name)).toEqual([expected])
  })

  it('si el nombre con el giro también existe, no se agrega (cuenta como omitido)', () => {
    const preview = barbershop([
      { template_key: null, name: 'Primer contacto', source_sector: null },
      { template_key: null, name: 'primer contacto (barbería)', source_sector: null },
    ])
    expect(preview.nameTaken.map((item) => item.name)).toEqual(['Primer contacto (Barbería)'])
    expect(preview.added.map((item) => item.name)).toEqual([
      'Seguimiento de cotización',
      'Recordatorio de cita',
      'Reactivar cliente',
      'Agradecimiento',
    ])
    expect(preview.missing - preview.added.length).toBe(1)
  })

  it('solo entran los que caben en el máximo de 50, por orden; el resto se omite', () => {
    // Desordenados a propósito: cuenta sort_order.
    const shuffled = [...BARBERSHOP_MESSAGES].reverse()
    const preview = barbershop(handMade(48), shuffled)
    expect(preview.added.map((item) => item.message.template_key)).toEqual([
      'first_contact',
      'quote_follow_up',
    ])
    expect(preview.overLimit.map((item) => item.template_key)).toEqual([
      'appointment_reminder',
      'reactivation',
      'thanks',
    ])
    expect(preview.missing).toBe(5)

    const full = barbershop(handMade(50))
    expect(full.added).toEqual([])
    expect(full.overLimit).toHaveLength(5)
    // Con más de 50 (no debería pasar) tampoco se agrega ninguno.
    expect(barbershop(handMade(52)).added).toEqual([])
  })

  it('los omitidos por nombre no ocupan lugar en el máximo', () => {
    const preview = barbershop([
      ...handMade(47),
      { template_key: null, name: 'Primer contacto', source_sector: null },
      { template_key: null, name: 'Primer contacto (Barbería)', source_sector: null },
    ])
    expect(preview.nameTaken).toHaveLength(1)
    expect(preview.added.map((item) => item.name)).toEqual(['Seguimiento de cotización'])
    expect(preview.overLimit).toHaveLength(3)
  })

  it('ya aplicada: tiene los 5 de Barbería (aunque les haya cambiado el nombre), no falta ninguno', () => {
    const applied: OrgMessageRef[] = BARBERSHOP_MESSAGES.map((item, index) => ({
      template_key: item.template_key,
      name: index === 0 ? 'Saludo de la barbería' : item.name,
      source_sector: 'barbershop',
    }))
    const preview = barbershop([...AUTO_REPAIR_MESSAGES, ...applied])
    expect(preview.missing).toBe(0)
    expect(preview.added).toEqual([])
    expect(preview.overLimit).toEqual([])
    expect(preview.nameTaken).toEqual([])
  })

  it('un mensaje hecho a mano o de otro giro no cuenta como el del giro', () => {
    const preview = barbershop([
      { template_key: null, name: 'Mi saludo', source_sector: null },
      { template_key: 'thanks', name: 'Gracias', source_sector: 'gym' },
    ])
    expect(preview.missing).toBe(5)
    expect(preview.added).toHaveLength(5)
  })
})

describe('appliedTemplateMessage', () => {
  const result = (added: string[], removed: string[], templatesAdded: number, skipped = 0) => ({
    added,
    removed,
    templates_added: templatesAdded,
    templates_skipped: skipped,
  })

  it('resume lo que hizo la base', () => {
    expect(
      appliedTemplateMessage(
        'Barbería',
        result(['Cita agendada', 'Cita confirmada'], ['A', 'B', 'C'], 5),
      ),
    ).toBe('Aplicamos la plantilla de Barbería: 2 etapas nuevas, 3 quitadas, 5 mensajes nuevos.')
    expect(appliedTemplateMessage('Gimnasio', result(['X'], [], 1))).toBe(
      'Aplicamos la plantilla de Gimnasio: 1 etapa nueva, 1 mensaje nuevo.',
    )
    expect(appliedTemplateMessage('Agencia', result([], ['X'], 0))).toBe(
      'Aplicamos la plantilla de Agencia: 1 etapa quitada.',
    )
    expect(appliedTemplateMessage('Agencia', result([], [], 0))).toBe(
      'Aplicamos la plantilla de Agencia: tus etapas quedaron en el orden de tu giro.',
    )
  })

  it('dice cuántos mensajes del giro no se agregaron y por qué puede ser', () => {
    expect(appliedTemplateMessage('Barbería', result(['Cita agendada'], [], 2, 3))).toBe(
      'Aplicamos la plantilla de Barbería: 1 etapa nueva, 2 mensajes nuevos. 3 mensajes de tu giro no se agregaron: no caben en el máximo de 50 plantillas o ya tienes otros con el mismo nombre.',
    )
    expect(appliedTemplateMessage('Barbería', result([], ['X'], 0, 1))).toBe(
      'Aplicamos la plantilla de Barbería: 1 etapa quitada. 1 mensaje de tu giro no se agregó: no cabe en el máximo de 50 plantillas o ya tienes uno con el mismo nombre.',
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
