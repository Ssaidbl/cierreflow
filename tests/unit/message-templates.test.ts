import { describe, expect, it } from 'vitest'

import {
  isDuplicateTemplateNameError,
  messageTemplateErrorMessage,
} from '@/features/message-templates/errors'
import { splitTemplateBody } from '@/features/message-templates/preview'
import {
  DUPLICATE_TEMPLATE_NAME,
  isDuplicateTemplateName,
  messageTemplateSchema,
  UNKNOWN_VARIABLES_MESSAGE,
} from '@/features/message-templates/schemas'
import { unknownVariables, variablesIn } from '@/features/message-templates/variables'
import {
  AUDIT_CATEGORY_TABLES,
  describeAuditEntry,
  type AuditEntry,
} from '@/features/settings/audit'
import { NotAvailableError } from '@/lib/errors'

function firstError(values: { name: string; body: string }): string | undefined {
  const result = messageTemplateSchema.safeParse(values)
  return result.success ? undefined : result.error.issues[0]?.message
}

describe('plantillas de mensaje: validación', () => {
  it('acepta un mensaje con las 5 variables y recorta espacios', () => {
    const result = messageTemplateSchema.parse({
      name: '  Confirmar cita  ',
      body: '  Hola {nombre}, soy {responsable} de {negocio}. Tu {servicio} queda en {monto}.  ',
    })
    expect(result).toEqual({
      name: 'Confirmar cita',
      body: 'Hola {nombre}, soy {responsable} de {negocio}. Tu {servicio} queda en {monto}.',
    })
  })

  it('pide el nombre y lo limita a 60 caracteres', () => {
    expect(firstError({ name: '   ', body: 'Hola' })).toBe('Escribe el nombre de la plantilla.')
    expect(firstError({ name: 'a'.repeat(61), body: 'Hola' })).toBe(
      'El nombre puede tener hasta 60 caracteres.',
    )
    expect(firstError({ name: 'a'.repeat(60), body: 'Hola' })).toBeUndefined()
  })

  it('pide el mensaje y lo limita a 1000 caracteres (sin contar los espacios de los extremos)', () => {
    expect(firstError({ name: 'Saludo', body: ' \n ' })).toBe('Escribe el mensaje.')
    expect(firstError({ name: 'Saludo', body: 'a'.repeat(1001) })).toBe(
      'El mensaje puede tener hasta 1000 caracteres.',
    )
    expect(firstError({ name: 'Saludo', body: ` ${'a'.repeat(1000)} ` })).toBeUndefined()
  })

  it('rechaza variables que CierreFlow no conoce', () => {
    expect(UNKNOWN_VARIABLES_MESSAGE).toBe(
      'Usa solo estas variables: {nombre}, {negocio}, {servicio}, {monto}, {responsable}.',
    )
    expect(firstError({ name: 'Saludo', body: 'Hola {cliente}' })).toBe(UNKNOWN_VARIABLES_MESSAGE)
    expect(firstError({ name: 'Saludo', body: 'Hola {Nombre}' })).toBe(UNKNOWN_VARIABLES_MESSAGE)
    // Llaves que no son una variable (con espacios o vacías) se quedan como texto.
    expect(firstError({ name: 'Saludo', body: 'Hola { nombre } {}' })).toBeUndefined()
  })

  it('un nombre repetido se detecta sin importar mayúsculas, salvo la misma plantilla', () => {
    const templates = [
      { id: 't1', name: 'Primer contacto' },
      { id: 't2', name: 'Agradecimiento' },
    ]
    expect(isDuplicateTemplateName('primer CONTACTO', templates)).toBe(true)
    expect(isDuplicateTemplateName('  Agradecimiento ', templates)).toBe(true)
    expect(isDuplicateTemplateName('agradecimiento', templates, 't2')).toBe(false)
    expect(isDuplicateTemplateName('Recordatorio', templates)).toBe(false)
  })
})

describe('variables en el texto', () => {
  it('variablesIn: en orden, sin repetir, también las desconocidas', () => {
    expect(variablesIn('Hola {nombre}, {nombre}: tu {servicio} por {monto} {cliente}')).toEqual([
      'nombre',
      'servicio',
      'monto',
      'cliente',
    ])
    expect(variablesIn('Sin variables { con espacio } {}')).toEqual([])
  })

  it('unknownVariables: solo las que no existen', () => {
    expect(unknownVariables('Hola {nombre} de {negocio}')).toEqual([])
    expect(unknownVariables('Hola {cliente}, {nombre} y {empresa}')).toEqual(['cliente', 'empresa'])
  })

  it('la vista previa separa las variables conocidas y deja las demás como texto', () => {
    expect(splitTemplateBody('Hola {nombre}, soy {cliente} de {negocio}.')).toEqual([
      { kind: 'text', text: 'Hola ' },
      { kind: 'variable', key: 'nombre' },
      { kind: 'text', text: ', soy {cliente} de ' },
      { kind: 'variable', key: 'negocio' },
      { kind: 'text', text: '.' },
    ])
    expect(splitTemplateBody('{monto}{monto}')).toEqual([
      { kind: 'variable', key: 'monto' },
      { kind: 'variable', key: 'monto' },
    ])
    expect(splitTemplateBody('Gracias')).toEqual([{ kind: 'text', text: 'Gracias' }])
    expect(splitTemplateBody('')).toEqual([])
  })
})

describe('plantillas de mensaje: errores', () => {
  const duplicate = {
    code: '23505',
    message: 'duplicate key value violates unique constraint "message_templates_org_name_key"',
  }

  it('nombre repetido (índice único) → mensaje claro', () => {
    expect(isDuplicateTemplateNameError(duplicate)).toBe(true)
    expect(messageTemplateErrorMessage(duplicate)).toBe(DUPLICATE_TEMPLATE_NAME)
    expect(DUPLICATE_TEMPLATE_NAME).toBe('Ya hay una plantilla con ese nombre.')
    // Otro 23505 no se confunde con el nombre.
    expect(isDuplicateTemplateNameError({ code: '23505', message: 'otro_indice' })).toBe(false)
  })

  it('el límite de 50 (P0001) pasa tal cual y una fila filtrada por la RLS se explica', () => {
    expect(
      messageTemplateErrorMessage({
        code: 'P0001',
        message: 'Puedes tener hasta 50 plantillas de mensaje.',
      }),
    ).toBe('Puedes tener hasta 50 plantillas de mensaje.')
    expect(messageTemplateErrorMessage(new NotAvailableError('Esta plantilla ya no existe.'))).toBe(
      'Esta plantilla ya no existe.',
    )
    expect(messageTemplateErrorMessage({ code: '42501', message: 'permission denied' })).toBe(
      'No tienes permiso para hacer esto.',
    )
  })
})

describe('bitácora de plantillas de mensaje', () => {
  const entry = (partial: Partial<AuditEntry>): AuditEntry => ({
    id: 1,
    action: 'update',
    table_name: 'message_templates',
    record_id: 'r',
    actor_id: 'u1',
    actor_label: 'Ana (ana@example.com)',
    subject_label: 'Confirmar cita',
    changes: {},
    created_at: '2026-11-18T18:00:00Z',
    ...partial,
  })

  it('crear, editar, renombrar y eliminar', () => {
    expect(describeAuditEntry(entry({ action: 'insert' }))).toBe(
      'Creó la plantilla de mensaje "Confirmar cita"',
    )
    expect(describeAuditEntry(entry({ changes: { body: true } }))).toBe(
      'Editó la plantilla "Confirmar cita"',
    )
    expect(
      describeAuditEntry(
        entry({
          subject_label: 'Confirmar visita',
          changes: { name: ['Confirmar cita', 'Confirmar visita'], body: true },
        }),
      ),
    ).toBe('Cambió el nombre de la plantilla "Confirmar cita" a "Confirmar visita"')
    expect(describeAuditEntry(entry({ action: 'delete' }))).toBe(
      'Eliminó la plantilla "Confirmar cita"',
    )
  })

  it('se ve en "Datos del negocio y plan" y en "Todo"', () => {
    expect(AUDIT_CATEGORY_TABLES.negocio).toContain('message_templates')
    expect(AUDIT_CATEGORY_TABLES.todo).toContain('message_templates')
    expect(AUDIT_CATEGORY_TABLES.equipo).not.toContain('message_templates')
  })
})
