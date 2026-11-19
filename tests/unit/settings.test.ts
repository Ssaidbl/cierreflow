import { describe, expect, it } from 'vitest'

import {
  actorText,
  AUDIT_CATEGORY_TABLES,
  describeAuditEntry,
  toAuditItems,
  type AuditEntry,
} from '@/features/settings/audit'
import {
  businessSchema,
  normalizeTaxId,
  RFC_PATTERN,
  isDuplicateStageName,
  stageNameSchema,
  toBusinessUpdate,
} from '@/features/settings/schemas'

let nextId = 1
function entry(partial: Partial<AuditEntry>): AuditEntry {
  return {
    id: nextId++,
    action: 'update',
    table_name: 'organizations',
    record_id: 'r',
    actor_id: 'u1',
    actor_label: 'Ana (ana@example.com)',
    subject_label: null,
    changes: {},
    created_at: '2026-11-17T18:00:00Z',
    ...partial,
  }
}

describe('bitácora en palabras', () => {
  it('equipo: entrar, salir, quitar, cambiar rol y transferir', () => {
    expect(
      describeAuditEntry(
        entry({
          action: 'member_join',
          table_name: 'organization_members',
          subject_label: 'Luis (luis@example.com)',
          changes: { role: [null, 'admin'] },
        }),
      ),
    ).toBe('Luis (luis@example.com) entró al equipo como Administrador')
    expect(describeAuditEntry(entry({ action: 'member_leave', subject_label: 'Luis' }))).toBe(
      'Luis salió del negocio',
    )
    expect(describeAuditEntry(entry({ action: 'member_remove', subject_label: 'Luis' }))).toBe(
      'Quitó a Luis del equipo',
    )
    expect(
      describeAuditEntry(
        entry({
          action: 'role_change',
          subject_label: 'Luis',
          changes: { role: ['member', 'admin'] },
        }),
      ),
    ).toBe('Cambió el rol de Luis de Miembro a Administrador')
    expect(describeAuditEntry(entry({ action: 'ownership_transfer', subject_label: 'Luis' }))).toBe(
      'Transfirió la propiedad del negocio a Luis',
    )
  })

  it('invitaciones: crear, cancelar, aceptar', () => {
    expect(
      describeAuditEntry(
        entry({
          action: 'invitation_create',
          table_name: 'organization_invitations',
          subject_label: 'eva@example.com',
          changes: { role: [null, 'member'] },
        }),
      ),
    ).toBe('Invitó a eva@example.com como Miembro')
    expect(
      describeAuditEntry(entry({ action: 'invitation_revoke', subject_label: 'eva@example.com' })),
    ).toBe('Canceló la invitación de eva@example.com')
    expect(
      describeAuditEntry(entry({ action: 'invitation_accept', subject_label: 'eva@example.com' })),
    ).toBe('eva@example.com aceptó su invitación')
  })

  it('embudo: agregar, renombrar, reordenar y eliminar etapas', () => {
    const stage = { table_name: 'pipeline_stages', subject_label: 'Visita' }
    expect(describeAuditEntry(entry({ ...stage, action: 'insert' }))).toBe(
      'Agregó la etapa "Visita"',
    )
    expect(describeAuditEntry(entry({ ...stage, action: 'delete' }))).toBe(
      'Eliminó la etapa "Visita"',
    )
    expect(
      describeAuditEntry(entry({ ...stage, changes: { name: ['Contactado', 'Primer contacto'] } })),
    ).toBe('Renombró la etapa "Contactado" a "Primer contacto"')
    expect(describeAuditEntry(entry({ ...stage, changes: { position: [1, 2] } }))).toBe(
      'Cambió el orden de las etapas del embudo',
    )
  })

  it('datos del negocio: lista los campos cambiados', () => {
    expect(
      describeAuditEntry(
        entry({
          changes: { name: ['A', 'B'], city: [null, 'Puebla'], business_phone: [null, 'x'] },
        }),
      ),
    ).toBe('Actualizó los datos del negocio: nombre, ciudad y teléfono')
  })

  it('el giro se llama "giro" en la bitácora', () => {
    expect(describeAuditEntry(entry({ changes: { sector: true } }))).toBe(
      'Actualizó los datos del negocio: giro',
    )
  })

  it('sin valores personales (S9-3): la bitácora sigue diciendo qué cambió', () => {
    // Datos del negocio: la base guarda solo los nombres de los campos.
    expect(
      describeAuditEntry(entry({ changes: { tax_id: true, address_line: true, name: true } })),
    ).toBe('Actualizó los datos del negocio: RFC, dirección y nombre')
    // Invitación: el correo llega como `true` y el rol con su valor.
    expect(
      describeAuditEntry(
        entry({
          action: 'invitation_create',
          table_name: 'organization_invitations',
          subject_label: 'eva@example.com',
          changes: { email: true, email_normalized: true, role: [null, 'admin'] },
        }),
      ),
    ).toBe('Invitó a eva@example.com como Administrador')
  })

  it('autor: nombre guardado, cuenta borrada o sistema', () => {
    expect(actorText({ actor_id: 'u1', actor_label: 'Ana (ana@example.com)' })).toBe(
      'Ana (ana@example.com)',
    )
    expect(actorText({ actor_id: 'u1', actor_label: null })).toBe('Alguien que ya no tiene cuenta')
    expect(actorText({ actor_id: null, actor_label: null })).toBe('El sistema')
  })

  it('exportar datos: formato y conteos (la base no guarda datos), en "Todo" y en "Datos del negocio"', () => {
    // start_data_export guarda números y el formato, no pares [anterior, nuevo].
    const exported = (changes: Record<string, unknown>) =>
      describeAuditEntry(
        entry({
          action: 'data_export',
          table_name: 'organizations',
          changes: changes as AuditEntry['changes'],
        }),
      )
    expect(exported({ contacts: 120, leads: 45, tasks: 30, activities: 200, format: 'xlsx' })).toBe(
      'Exportó datos a Excel: 120 contactos, 45 oportunidades, 30 tareas y 200 actividades',
    )
    expect(exported({ contacts: 120, format: 'csv' })).toBe('Exportó a CSV: 120 contactos')
    expect(exported({ leads: 1, format: 'csv' })).toBe('Exportó a CSV: 1 oportunidad')
    expect(exported({ activities: 1, tasks: 0, contacts: 1, leads: 2, format: 'xlsx' })).toBe(
      'Exportó datos a Excel: 1 contacto, 2 oportunidades, 0 tareas y 1 actividad',
    )
    expect(exported({ tasks: 1_250, format: 'csv' })).toBe('Exportó a CSV: 1,250 tareas')
    // La bitácora las encuentra por su tabla (organizations), sin filtrar por acción.
    expect(AUDIT_CATEGORY_TABLES.todo).toContain('organizations')
    expect(AUDIT_CATEGORY_TABLES.negocio).toContain('organizations')
  })

  it('plan: asignar, registrar un pago y cancelar (autor "CierreFlow", fechas sin cambio de zona)', () => {
    const plan = {
      table_name: 'organization_subscriptions',
      actor_id: null,
      actor_label: 'CierreFlow',
      subject_label: 'Fundador',
    }
    const assign = entry({
      ...plan,
      action: 'plan_assign',
      changes: {
        plan: ['Gratis', 'Fundador'],
        status: ['active', 'active'],
        paid_until: [null, '2026-12-19'],
      },
    })
    expect(describeAuditEntry(assign)).toBe(
      'Asignó el plan Fundador (pagado hasta el 19 de diciembre de 2026)',
    )
    expect(actorText(assign)).toBe('CierreFlow')
    expect(
      describeAuditEntry(
        entry({
          ...plan,
          action: 'plan_assign',
          subject_label: 'Gratis',
          changes: { plan: ['Fundador', 'Gratis'], paid_until: ['2026-12-19', null] },
        }),
      ),
    ).toBe('Asignó el plan Gratis')
    expect(
      describeAuditEntry(
        entry({
          ...plan,
          action: 'plan_renew',
          changes: { paid_until: ['2026-12-19', '2027-01-19'] },
        }),
      ),
    ).toBe('Registró un pago: el plan Fundador queda pagado hasta el 19 de enero de 2027')
    // El 1 de enero no se recorre al 31 de diciembre aunque la zona del negocio esté detrás de UTC.
    expect(
      describeAuditEntry(
        entry({
          ...plan,
          action: 'plan_cancel',
          changes: { status: ['active', 'canceled'], paid_until: ['2027-01-01', '2027-01-01'] },
        }),
      ),
    ).toBe('Canceló el plan Fundador; el servicio termina el 1 de enero de 2027')
    // Un cambio de fecha hecho a mano (Editor de SQL): registro genérico, sin autor.
    const manual = (changes: AuditEntry['changes']) =>
      describeAuditEntry(
        entry({ table_name: 'organization_subscriptions', action: 'update', changes }),
      )
    expect(manual({ paid_until: ['2026-12-19', '2026-11-16'] })).toBe(
      'Cambió la fecha de pago: pagado hasta el 16 de noviembre de 2026',
    )
    expect(manual({ paid_until: ['2026-12-19', null] })).toBe(
      'Quitó la fecha de pago (sin "pagado hasta")',
    )
    expect(
      manual({ paid_until: ['2026-12-19', '2026-11-16'], status: ['active', 'past_due'] }),
    ).toBe(
      'Cambió la fecha de pago: pagado hasta el 16 de noviembre de 2026; también cambió: estado',
    )
    // Por falta de pago: el último día de servicio es el de la cancelación, no el "pagado hasta" vencido.
    expect(
      describeAuditEntry(
        entry({
          ...plan,
          action: 'plan_cancel',
          changes: {
            status: ['active', 'canceled'],
            paid_until: ['2026-11-04', '2026-11-04'],
            service_ends_on: [null, '2026-11-19'],
          },
        }),
      ),
    ).toBe('Canceló el plan Fundador; el servicio termina el 19 de noviembre de 2026')
  })

  it('reordenar varias etapas a la vez se muestra como un solo renglón', () => {
    const at = '2026-11-17T19:00:00Z'
    const moves = [1, 2, 3].map((n) =>
      entry({ table_name: 'pipeline_stages', created_at: at, changes: { position: [n, n + 1] } }),
    )
    const items = toAuditItems(moves)
    expect(items).toHaveLength(1)
    expect(items[0]?.text).toBe('Cambió el orden de las etapas del embudo')
  })

  it('la renumeración al agregar una etapa no aparece aparte', () => {
    const at = '2026-11-17T20:00:00Z'
    const items = toAuditItems([
      entry({
        table_name: 'pipeline_stages',
        action: 'insert',
        subject_label: 'Visita',
        created_at: at,
      }),
      entry({ table_name: 'pipeline_stages', created_at: at, changes: { position: [4, 5] } }),
      entry({ table_name: 'pipeline_stages', created_at: at, changes: { position: [5, 6] } }),
    ])
    expect(items.map((item) => item.text)).toEqual(['Agregó la etapa "Visita"'])
  })

  it('"Todo" incluye exactamente las tablas de las categorías', () => {
    const { todo, ...rest } = AUDIT_CATEGORY_TABLES
    expect([...todo].sort()).toEqual(Object.values(rest).flat().sort())
  })
})

describe('datos del negocio', () => {
  it('normaliza el teléfono a E.164 y guarda null en lo vacío', () => {
    const values = businessSchema.parse({
      name: '  Taller Demo ',
      sector: 'auto_repair',
      city: ' Puebla ',
      state: 'Puebla',
      phone: '222 123 4567',
      taxId: '',
      addressLine: '',
      postalCode: '',
    })
    expect(toBusinessUpdate(values)).toEqual({
      name: 'Taller Demo',
      sector: 'auto_repair',
      city: 'Puebla',
      state: 'Puebla',
      business_phone: '+522221234567',
      tax_id: null,
      address_line: null,
      postal_code: null,
    })
  })

  it('rechaza un nombre corto y un teléfono inválido', () => {
    const result = businessSchema.safeParse({
      name: 'A',
      sector: 'general',
      city: '',
      state: '',
      phone: '123',
      taxId: '',
      addressLine: '',
      postalCode: '',
    })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path[0]).sort()).toEqual(['name', 'phone'])
  })

  it('acepta un estado anterior que no está en la lista', () => {
    expect(
      businessSchema.safeParse({
        name: 'Taller',
        sector: 'general',
        city: '',
        state: 'CDMX',
        phone: '',
        taxId: '',
        addressLine: '',
        postalCode: '',
      }).success,
    ).toBe(true)
  })

  it('el giro es obligatorio y es una clave del catálogo (no el sector de texto libre de antes)', () => {
    const values = {
      name: 'Taller',
      city: '',
      state: '',
      phone: '',
      taxId: '',
      addressLine: '',
      postalCode: '',
    }
    expect(businessSchema.safeParse({ ...values, sector: 'barbershop' }).success).toBe(true)
    for (const sector of ['', 'Taller mecánico (demo)']) {
      const result = businessSchema.safeParse({ ...values, sector })
      expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(['sector'])
    }
  })
})

describe('nombres de etapas', () => {
  const stages = [
    { id: '1', name: 'Nuevo' },
    { id: '2', name: 'Cotización enviada' },
  ]

  it('no repite nombres sin importar mayúsculas, salvo la etapa que se edita', () => {
    expect(isDuplicateStageName(' nuevo ', stages)).toBe(true)
    expect(isDuplicateStageName('COTIZACIÓN ENVIADA', stages)).toBe(true)
    expect(isDuplicateStageName('Nuevo', stages, '1')).toBe(false)
    expect(isDuplicateStageName('Visita', stages)).toBe(false)
  })

  it('de 1 a 60 caracteres', () => {
    expect(stageNameSchema.safeParse('   ').success).toBe(false)
    expect(stageNameSchema.safeParse('x'.repeat(61)).success).toBe(false)
    expect(stageNameSchema.parse('  Visita  ')).toBe('Visita')
  })
})

describe('RFC y dirección (mismas reglas que los checks de la base)', () => {
  const base = { name: 'Taller', sector: 'general', city: '', state: '', phone: '' }

  it('normaliza el RFC: sin espacios ni guiones y en mayúsculas', () => {
    expect(normalizeTaxId(' abc-010203 xy9 ')).toBe('ABC010203XY9')
    const values = businessSchema.parse({
      ...base,
      taxId: 'ñabc 010203 xy9',
      addressLine: ' Av. Reforma 100 ',
      postalCode: '06000',
    })
    expect(toBusinessUpdate(values)).toMatchObject({
      tax_id: 'ÑABC010203XY9',
      address_line: 'Av. Reforma 100',
      postal_code: '06000',
    })
  })

  it('acepta persona moral (3 letras) y física (4); rechaza lo demás', () => {
    expect(RFC_PATTERN.test('ABC010203XY9')).toBe(true)
    expect(RFC_PATTERN.test('ABCD010203XY9')).toBe(true)
    expect(RFC_PATTERN.test('AB010203XY9')).toBe(false)
    expect(RFC_PATTERN.test('ABC0102XY9')).toBe(false)
    expect(RFC_PATTERN.test('ABC010203XY')).toBe(false)
    const result = businessSchema.safeParse({
      ...base,
      taxId: 'XYZ',
      addressLine: 'x'.repeat(301),
      postalCode: '0600',
    })
    expect(result.error?.issues.map((issue) => issue.path[0]).sort()).toEqual([
      'addressLine',
      'postalCode',
      'taxId',
    ])
  })

  it('son opcionales: vacíos se guardan como null', () => {
    const values = businessSchema.parse({ ...base, taxId: '', addressLine: '', postalCode: '' })
    expect(toBusinessUpdate(values)).toMatchObject({
      tax_id: null,
      address_line: null,
      postal_code: null,
    })
  })
})
