import { describe, expect, it } from 'vitest'

import { contactErrorMessage } from '@/features/contacts/errors'
import {
  emptyQuickAdd,
  quickAddDisplayName,
  quickAddSchema,
  splitFullName,
  toQuickAddArgs,
  type QuickAddValues,
} from '@/features/quick-add/schemas'

const ORG = '00000000-0000-4000-8000-000000000001'
const REQUEST = '00000000-0000-4000-8000-000000000002'
const CONTACT = '00000000-0000-4000-8000-000000000003'

const valid = (overrides: Partial<QuickAddValues> = {}): QuickAddValues => ({
  ...emptyQuickAdd,
  name: 'Ana López',
  phone: '55 1234 5678',
  title: 'Afinación mayor',
  ...overrides,
})

function errorsOf(values: QuickAddValues): Record<string, string> {
  const result = quickAddSchema.safeParse(values)
  return result.success
    ? {}
    : Object.fromEntries(result.error.issues.map((i) => [String(i.path[0]), i.message]))
}

describe('quickAddSchema', () => {
  it('nombre, teléfono y lo que le interesa son obligatorios; el valor no', () => {
    expect(quickAddSchema.safeParse(valid()).success).toBe(true)
    expect(errorsOf(emptyQuickAdd)).toEqual({
      name: 'Escribe el nombre.',
      phone: 'Escribe un teléfono válido, por ejemplo 55 1234 5678.',
      title: 'Escribe qué le interesa.',
    })
  })

  it('recorta espacios', () => {
    const parsed = quickAddSchema.parse(
      valid({
        name: '  Ana López ',
        phone: ' 55 1234 5678 ',
        title: ' Afinación ',
        value: ' 900 ',
      }),
    )
    expect(parsed).toEqual({
      name: 'Ana López',
      phone: '55 1234 5678',
      title: 'Afinación',
      value: '900',
    })
  })

  it.each([
    ['name', 'x'.repeat(101), 'El nombre puede tener hasta 100 caracteres.'],
    ['title', 'x'.repeat(151), 'Lo que le interesa puede tener hasta 150 caracteres.'],
  ] as const)('%s respeta el límite de la base de datos', (field, value, message) => {
    expect(errorsOf(valid({ [field]: value }))).toEqual({ [field]: message })
    expect(errorsOf(valid({ [field]: value.slice(1) }))).toEqual({})
  })

  it.each(['123', 'abc', '55 1234', '+52 55'])('rechaza el teléfono "%s"', (phone) => {
    expect(errorsOf(valid({ phone }))).toEqual({
      phone: 'Escribe un teléfono válido, por ejemplo 55 1234 5678.',
    })
  })

  it.each(['55 1234 5678', '(55) 1234-5678', '+52 1 55 1234 5678', '+1 415 555 0100'])(
    'acepta el teléfono "%s"',
    (phone) => {
      expect(errorsOf(valid({ phone }))).toEqual({})
    },
  )

  it.each(['12,500.50', '$ 3500', '900.5', ''])('acepta el valor "%s"', (value) => {
    expect(errorsOf(valid({ value }))).toEqual({})
  })

  it('rechaza un valor que no es monto o que es demasiado grande', () => {
    expect(errorsOf(valid({ value: '12.5.0' }))).toEqual({
      value: 'Escribe un monto válido, por ejemplo 12,500.00.',
    })
    expect(errorsOf(valid({ value: '-100' }))).toEqual({
      value: 'Escribe un monto válido, por ejemplo 12,500.00.',
    })
    expect(errorsOf(valid({ value: '1000000000000' }))).toEqual({
      value: 'El monto es demasiado grande.',
    })
  })
})

describe('splitFullName', () => {
  it.each([
    ['Ana', 'Ana', null],
    ['Ana López', 'Ana', 'López'],
    ['  Ana   María   López Ruiz ', 'Ana', 'María López Ruiz'],
    ['Ñoño Pérez', 'Ñoño', 'Pérez'],
  ])('"%s" → nombre "%s", apellidos %j', (input, firstName, lastName) => {
    expect(splitFullName(input)).toEqual({ firstName, lastName })
  })

  it('el nombre visible queda igual que lo escrito, sin espacios repetidos', () => {
    expect(quickAddDisplayName('  Ana   María   López ')).toBe('Ana María López')
    expect(quickAddDisplayName('Ana')).toBe('Ana')
    expect(quickAddDisplayName('   ')).toBe('')
  })
})

describe('toQuickAddArgs', () => {
  it('contacto nuevo: nombre partido, teléfono en E.164 y valor como número', () => {
    expect(
      toQuickAddArgs(
        ORG,
        valid({ name: ' Ana  María López ', title: ' Afinación mayor ', value: '$12,500.50' }),
        REQUEST,
      ),
    ).toEqual({
      p_organization_id: ORG,
      p_first_name: 'Ana',
      p_last_name: 'María López',
      p_phone: '+525512345678',
      p_title: 'Afinación mayor',
      p_value: 12500.5,
      p_request_id: REQUEST,
    })
  })

  it('sin apellidos no manda p_last_name y sin valor manda 0', () => {
    const args = toQuickAddArgs(ORG, valid({ name: 'Ana', value: '' }), REQUEST)
    expect(args).not.toHaveProperty('p_last_name')
    expect(args.p_first_name).toBe('Ana')
    expect(args.p_value).toBe(0)
  })

  it('quita el 1 de los celulares viejos de México', () => {
    expect(toQuickAddArgs(ORG, valid({ phone: '+52 1 55 1234 5678' }), REQUEST).p_phone).toBe(
      '+525512345678',
    )
  })

  it('contacto existente: manda su id y no manda el nombre ni el teléfono escritos', () => {
    expect(toQuickAddArgs(ORG, valid({ value: '3500' }), REQUEST, CONTACT)).toEqual({
      p_organization_id: ORG,
      p_first_name: '',
      p_phone: '',
      p_existing_contact_id: CONTACT,
      p_title: 'Afinación mayor',
      p_value: 3500,
      p_request_id: REQUEST,
    })
  })
})

describe('errores de quick_add_lead', () => {
  it('teléfono repetido (índice único) → mensaje claro', () => {
    expect(
      contactErrorMessage({
        code: '23505',
        message: 'duplicate key value violates unique constraint "contacts_org_phone_unique"',
      }),
    ).toBe('Ya existe un contacto con ese teléfono en tu negocio.')
  })

  it.each([
    ['22023', 'Escribe un teléfono válido, por ejemplo 55 1234 5678.'],
    ['22023', 'Escribe qué le interesa (hasta 150 caracteres).'],
    ['22023', 'El valor estimado no es válido.'],
    ['P0001', 'El contacto elegido no existe o está en la papelera.'],
    ['P0001', 'Tu embudo no tiene etapas abiertas. Revisa Configuración → Embudo.'],
  ])('mensaje propio de la base (%s) se muestra tal cual: %s', (code, message) => {
    expect(contactErrorMessage({ code, message })).toBe(message)
  })

  it('sin acceso al negocio → mensaje de permiso', () => {
    expect(
      contactErrorMessage({ code: '42501', message: 'No tienes acceso a este negocio.' }),
    ).toBe('No tienes permiso para hacer esto.')
  })
})
