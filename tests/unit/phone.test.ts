import { describe, expect, it } from 'vitest'

import { normalizePhone } from '@/lib/phone'

describe('normalizePhone', () => {
  it.each([
    ['55 1234 5678', '+525512345678'],
    ['(55) 1234-5678', '+525512345678'],
    ['+52 1 55 1234 5678', '+525512345678'],
    ['+1 415 555 0100', '+14155550100'],
  ])('"%s" → %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected)
  })
  it.each(['123', '', '   ', 'no es teléfono'])('"%s" no es válido', (input) => {
    expect(normalizePhone(input)).toBeNull()
  })
})
