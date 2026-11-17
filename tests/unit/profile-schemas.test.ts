import { describe, expect, it } from 'vitest'

import { initialsOf } from '@/features/profile/hooks'
import { profileSchema } from '@/features/profile/schemas'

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
