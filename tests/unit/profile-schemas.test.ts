import { describe, expect, it } from 'vitest'

import { initialsOf } from '@/features/profile/hooks'
import { profileSchema, verificationCodeSchema } from '@/features/profile/schemas'

describe('profileSchema', () => {
  it('usa las mismas reglas del nombre que el registro', () => {
    expect(profileSchema.parse({ fullName: '  Ana Pérez ' })).toEqual({ fullName: 'Ana Pérez' })
    expect(profileSchema.safeParse({ fullName: 'A' }).success).toBe(false)
  })
})

describe('initialsOf', () => {
  it.each([
    ['Ana Pérez López', 'ana@example.com', 'AP'],
    ['  óscar  ', 'oscar@example.com', 'Ó'],
    [null, 'bruno@example.com', 'B'],
    ['', 'carla@example.com', 'C'],
  ])('%j / %s → %s', (fullName, email, expected) => {
    expect(initialsOf(fullName, email)).toBe(expected)
  })
})

describe('verificationCodeSchema', () => {
  it('acepta 6 dígitos, aunque traigan espacios alrededor', () => {
    expect(verificationCodeSchema.parse({ code: ' 420233 ' })).toEqual({ code: '420233' })
  })
  it.each(['', '12345', '1234567', 'abcdef', '12 345'])('rechaza %j', (code) => {
    const result = verificationCodeSchema.safeParse({ code })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe('Escribe el código de 6 dígitos que te enviamos.')
  })
})
