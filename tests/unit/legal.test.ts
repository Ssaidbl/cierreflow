import { describe, expect, it } from 'vitest'

import { describeTermsVersion, formatLegalDate, parseTermsVersion } from '@/features/legal/dates'
import { acceptTermsSchema } from '@/features/legal/schemas'
import { TERMS_VERSION } from '@/features/legal/terms-content'

describe('fechas de los textos legales', () => {
  it('la versión de los términos se lee completa y en español', () => {
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}(\.[1-9])?$/)
    expect(TERMS_VERSION).toBe('2026-11-21.1')
    expect(formatLegalDate('2026-11-19')).toBe('19 de noviembre de 2026')
    expect(describeTermsVersion('2026-11-19')).toBe('versión del 19 de noviembre de 2026')
    expect(describeTermsVersion('2026-11-19.2')).toBe('versión 2 del 19 de noviembre de 2026')
    expect(parseTermsVersion('2026-11-19.2')).toEqual({ day: '2026-11-19', revision: 2 })
    // La primera versión de un día (".1") se lee sin número: "versión 1" parecería la primera de los términos.
    expect(parseTermsVersion('2026-11-21.1')).toEqual({ day: '2026-11-21', revision: 1 })
    expect(describeTermsVersion('2026-11-21.1')).toBe('versión del 21 de noviembre de 2026')
    expect(describeTermsVersion(TERMS_VERSION)).toBe('versión del 21 de noviembre de 2026')
  })

  it('no cambia de día por la zona horaria (primer y último día del año)', () => {
    expect(formatLegalDate('2027-01-01')).toBe('1 de enero de 2027')
    expect(formatLegalDate('2026-12-31')).toBe('31 de diciembre de 2026')
  })
})

describe('acceptTermsSchema', () => {
  it('exige marcar la casilla, con un mensaje claro', () => {
    const result = acceptTermsSchema.safeParse({ accepted: false })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe('Marca la casilla para continuar.')
    expect(acceptTermsSchema.safeParse({ accepted: true }).success).toBe(true)
  })
})
