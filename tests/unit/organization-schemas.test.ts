import { describe, expect, it } from 'vitest'

import { createOrganizationSchema, toOrganizationDetails } from '@/features/organizations/schemas'

const base = { name: 'Taller Pérez', industry: '', city: '', state: '', phone: '' } as const

describe('createOrganizationSchema', () => {
  it('solo el nombre es obligatorio', () => {
    expect(createOrganizationSchema.safeParse(base).success).toBe(true)
    expect(createOrganizationSchema.safeParse({ ...base, name: ' X ' }).success).toBe(false)
  })
  it('valida sector y estado contra la lista', () => {
    expect(
      createOrganizationSchema.safeParse({
        ...base,
        industry: 'Comercio o tienda',
        state: 'Jalisco',
      }).success,
    ).toBe(true)
    expect(
      createOrganizationSchema.safeParse({ ...base, industry: 'Minería espacial' }).success,
    ).toBe(false)
    expect(createOrganizationSchema.safeParse({ ...base, state: 'Texas' }).success).toBe(false)
  })
  it('valida el teléfono', () => {
    expect(createOrganizationSchema.safeParse({ ...base, phone: '33 1234 5678' }).success).toBe(
      true,
    )
    expect(createOrganizationSchema.safeParse({ ...base, phone: '123' }).success).toBe(false)
  })
})

describe('toOrganizationDetails', () => {
  it('convierte vacíos en null y el teléfono a E.164', () => {
    const values = createOrganizationSchema.parse({
      ...base,
      city: ' Guadalajara ',
      state: 'Jalisco',
      phone: '33 1234 5678',
    })
    expect(toOrganizationDetails(values)).toEqual({
      industry: null,
      city: 'Guadalajara',
      state: 'Jalisco',
      business_phone: '+523312345678',
    })
  })
})
