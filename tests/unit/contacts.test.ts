import { describe, expect, it } from 'vitest'

import { contactErrorMessage, NotAvailableError } from '@/features/contacts/errors'
import {
  activityFormSchema,
  contactFormSchema,
  duplicateKeys,
  emptyContactForm,
  toContactWrite,
  type ContactFormValues,
} from '@/features/contacts/schemas'
import { normalizeSearchTerm } from '@/features/contacts/search'
import { formatPhone, normalizePhone } from '@/lib/phone'

const valid = (overrides: Partial<ContactFormValues> = {}): ContactFormValues => ({
  ...emptyContactForm,
  firstName: 'Ana',
  ...overrides,
})

function errorsOf(values: ContactFormValues): Record<string, string> {
  const result = contactFormSchema.safeParse(values)
  return result.success
    ? {}
    : Object.fromEntries(result.error.issues.map((i) => [String(i.path[0]), i.message]))
}

describe('contactFormSchema', () => {
  it('solo el nombre es obligatorio', () => {
    expect(contactFormSchema.safeParse(valid()).success).toBe(true)
    expect(errorsOf(valid({ firstName: '   ' }))).toEqual({ firstName: 'Escribe el nombre.' })
  })

  it('recorta espacios', () => {
    const parsed = contactFormSchema.parse(
      valid({ firstName: '  Ana  ', email: ' ana@example.com ' }),
    )
    expect(parsed.firstName).toBe('Ana')
    expect(parsed.email).toBe('ana@example.com')
  })

  it.each([
    ['firstName', 'x'.repeat(101), 'El nombre puede tener hasta 100 caracteres.'],
    ['lastName', 'x'.repeat(101), 'Los apellidos pueden tener hasta 100 caracteres.'],
    ['companyName', 'x'.repeat(151), 'El nombre de la empresa puede tener hasta 150 caracteres.'],
    ['jobTitle', 'x'.repeat(101), 'El puesto puede tener hasta 100 caracteres.'],
    ['notes', 'x'.repeat(5001), 'Las notas pueden tener hasta 5000 caracteres.'],
  ] as const)('%s respeta el límite de la base de datos', (field, value, message) => {
    expect(errorsOf(valid({ [field]: value }))).toEqual({ [field]: message })
  })

  it.each(['no-es-correo', 'ana@', '@example.com', 'ana @example.com'])(
    'rechaza el correo "%s"',
    (email) => {
      expect(errorsOf(valid({ email }))).toEqual({
        email: 'Escribe un correo válido, por ejemplo nombre@empresa.com.',
      })
    },
  )

  it.each(['123', '55 12', 'teléfono'])('rechaza el teléfono "%s"', (phone) => {
    expect(errorsOf(valid({ phone }))).toEqual({
      phone: 'Escribe un teléfono válido, por ejemplo 55 1234 5678.',
    })
  })

  it('rechaza un origen fuera del catálogo y un responsable que no es uuid', () => {
    const errors = errorsOf(valid({ source: 'tiktok' as never, ownerId: 'yo' }))
    expect(Object.keys(errors).sort()).toEqual(['ownerId', 'source'])
  })
})

describe('toContactWrite', () => {
  it('normaliza el teléfono a E.164, el correo a minúsculas y deja null lo vacío', () => {
    const values = contactFormSchema.parse(
      valid({
        lastName: 'Pérez',
        email: ' Ana.Perez@Example.COM ',
        phone: '55 1234 5678',
        source: 'referral',
      }),
    )
    expect(toContactWrite(values)).toEqual({
      first_name: 'Ana',
      last_name: 'Pérez',
      email: 'ana.perez@example.com',
      phone: '+525512345678',
      company_name: null,
      job_title: null,
      source: 'referral',
      owner_id: null,
      notes: null,
    })
  })

  it('un teléfono extranjero conserva su lada', () => {
    expect(toContactWrite(valid({ phone: '+1 415 555 0100' })).phone).toBe('+14155550100')
  })
})

describe('normalización de teléfonos (ROADMAP sesión 4, criterio 2)', () => {
  it.each([
    ['55 1234 5678', '+525512345678'],
    ['+1 415 555 0100', '+14155550100'],
  ])('"%s" → %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected)
  })
  it('"123" → error', () => {
    expect(normalizePhone('123')).toBeNull()
  })
  it('se muestra legible', () => {
    expect(formatPhone('+525512345678')).toBe('+52 55 1234 5678')
    expect(formatPhone('no-e164')).toBe('no-e164')
  })
})

describe('duplicateKeys', () => {
  it('compara correo en minúsculas y teléfono en E.164', () => {
    expect(duplicateKeys({ email: ' ANA@Example.com', phone: '(55) 1234-5678' })).toEqual({
      email: 'ana@example.com',
      phone: '+525512345678',
    })
  })
  it('ignora lo vacío o incompleto', () => {
    expect(duplicateKeys({ email: 'ana@', phone: '55' })).toEqual({ email: null, phone: null })
  })
})

describe('normalizeSearchTerm', () => {
  it.each([
    ['José', 'jose'],
    ['  MARÍA   Ñúñez ', 'maria nunez'],
    ['55 1234 5678', '5512345678'],
    ['+52 (55) 1234-5678', '+525512345678'],
    ['100%_*\\', '100'],
    ['ana@example.com', 'ana@example.com'],
  ])('"%s" → "%s"', (input, expected) => {
    expect(normalizeSearchTerm(input)).toBe(expected)
  })
  it.each(['', '   ', '%%', '*'])('"%s" no busca nada', (input) => {
    expect(normalizeSearchTerm(input)).toBeNull()
  })
})

describe('activityFormSchema', () => {
  it('una nota necesita texto; una llamada no', () => {
    expect(activityFormSchema.safeParse({ type: 'note', body: '  ' }).success).toBe(false)
    expect(activityFormSchema.safeParse({ type: 'call', body: '' }).success).toBe(true)
  })
  it('no permite crear cambios de etapa a mano', () => {
    expect(activityFormSchema.safeParse({ type: 'stage_change', body: 'x' }).success).toBe(false)
  })
  it('respeta el límite de 5000 caracteres', () => {
    expect(activityFormSchema.safeParse({ type: 'call', body: 'x'.repeat(5001) }).success).toBe(
      false,
    )
  })
})

describe('contactErrorMessage', () => {
  const unique = (constraint: string) => ({
    code: '23505',
    message: `duplicate key value violates unique constraint "${constraint}"`,
  })
  it('distingue correo y teléfono duplicados', () => {
    expect(contactErrorMessage(unique('contacts_org_email_unique'))).toBe(
      'Ya existe un contacto con ese correo en tu negocio.',
    )
    expect(contactErrorMessage(unique('contacts_org_phone_unique'))).toBe(
      'Ya existe un contacto con ese teléfono en tu negocio.',
    )
  })
  it('explica por qué no se puede restaurar', () => {
    expect(contactErrorMessage(unique('contacts_org_email_unique'), 'restore')).toMatch(
      /^No se puede restaurar/,
    )
  })
  it('traduce permisos y el límite del plan', () => {
    expect(
      contactErrorMessage({ code: '42501', message: 'new row violates row-level security' }),
    ).toBe('No tienes permiso para hacer esto.')
    expect(
      contactErrorMessage({ code: 'P0001', message: 'Tu plan permite hasta 500 contactos.' }),
    ).toBe('Tu plan permite hasta 500 contactos.')
  })
  it('un responsable que ya no es del equipo', () => {
    expect(
      contactErrorMessage({
        code: '23503',
        message: 'violates foreign key constraint "contacts_owner_fk"',
      }),
    ).toBe('La persona responsable ya no es parte de tu equipo. Elige a alguien más.')
  })
  it('una escritura filtrada por la RLS', () => {
    expect(contactErrorMessage(new NotAvailableError('Este contacto ya no está disponible.'))).toBe(
      'Este contacto ya no está disponible.',
    )
  })
})
