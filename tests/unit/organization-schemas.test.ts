import { describe, expect, it } from 'vitest'

import { createOrganizationSchema, toOrganizationDetails } from '@/features/organizations/schemas'

const base = { name: 'Taller Pérez', sector: 'general', city: '', state: '', phone: '' } as const

describe('createOrganizationSchema', () => {
  it('el nombre y el giro son obligatorios; lo demás es opcional', () => {
    expect(createOrganizationSchema.safeParse(base).success).toBe(true)
    expect(createOrganizationSchema.safeParse({ ...base, name: ' X ' }).success).toBe(false)
    const withoutSector = createOrganizationSchema.safeParse({ ...base, sector: '' })
    expect(withoutSector.success).toBe(false)
    expect(withoutSector.error?.issues.map((issue) => issue.path[0])).toEqual(['sector'])
  })
  it('el giro es una clave del catálogo, no un texto libre', () => {
    expect(createOrganizationSchema.safeParse({ ...base, sector: 'auto_repair' }).success).toBe(
      true,
    )
    expect(
      createOrganizationSchema.safeParse({ ...base, sector: 'Minería espacial' }).success,
    ).toBe(false)
    expect(createOrganizationSchema.safeParse({ ...base, sector: 'Barbershop' }).success).toBe(
      false,
    )
  })
  it('valida el estado contra la lista', () => {
    expect(createOrganizationSchema.safeParse({ ...base, state: 'Jalisco' }).success).toBe(true)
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
  it('convierte vacíos en null y el teléfono a E.164 (el giro va en la RPC, no aquí)', () => {
    const values = createOrganizationSchema.parse({
      ...base,
      sector: 'barbershop',
      city: ' Guadalajara ',
      state: 'Jalisco',
      phone: '33 1234 5678',
    })
    expect(toOrganizationDetails(values)).toEqual({
      city: 'Guadalajara',
      state: 'Jalisco',
      business_phone: '+523312345678',
    })
  })
})
