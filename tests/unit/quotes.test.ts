import { describe, expect, it } from 'vitest'

import {
  isLinkExpired,
  quoteLinkSchema,
  quoteMessage,
  quoteUrl,
  tokenFromHash,
} from '@/features/quotes/rules'

const TOKEN = 'ab'.repeat(32)

describe('liga de la cotización: reglas', () => {
  it('el token va en el fragmento (#), que el navegador no envía al servidor', () => {
    expect(quoteUrl('https://cierreflow.example', TOKEN)).toBe(
      `https://cierreflow.example/cotizacion#${TOKEN}`,
    )
  })

  it('solo acepta un token de 64 caracteres hexadecimales', () => {
    expect(tokenFromHash(`#${TOKEN}`)).toBe(TOKEN)
    expect(tokenFromHash(`#${TOKEN.toUpperCase()}`)).toBe(TOKEN)
    expect(tokenFromHash('')).toBeNull()
    expect(tokenFromHash('#abc')).toBeNull()
    expect(tokenFromHash(`#${TOKEN}x`)).toBeNull()
    expect(tokenFromHash(`#${'g'.repeat(64)}`)).toBeNull()
  })

  it('anticipo mayor que cero, no mayor que el valor ni que el tope', () => {
    const schema = quoteLinkSchema({ leadValue: 3500, maxAmount: 500 })
    const error = (deposit: string) => {
      const result = schema.safeParse({ deposit })
      return result.success ? null : result.error.issues[0]?.message
    }
    expect(error('300')).toBeNull()
    expect(error('')).toBe('Escribe el anticipo, por ejemplo 1,500.00.')
    expect(error('0')).toBe('Escribe el anticipo, por ejemplo 1,500.00.')
    expect(error('500.01')).toBe('Por ahora el anticipo máximo es de $500.00.')
    expect(
      quoteLinkSchema({ leadValue: 100, maxAmount: 500 }).safeParse({ deposit: '100.01' }).success,
    ).toBe(false)
  })

  it('una liga vence en su fecha', () => {
    const now = Date.parse('2026-12-04T12:00:00Z')
    expect(isLinkExpired({ expires_at: '2026-12-04T12:00:00Z' }, now)).toBe(true)
    expect(isLinkExpired({ expires_at: '2026-12-11T12:00:00Z' }, now)).toBe(false)
  })

  it('el mensaje de WhatsApp lleva el negocio, el servicio, el anticipo y la liga', () => {
    const text = quoteMessage({
      business: 'Taller Demo A',
      service: 'Afinación',
      deposit: 300,
      url: 'https://x/cotizacion#t',
    })
    expect(text).toContain('Taller Demo A')
    expect(text).toContain('Afinación')
    expect(text).toContain('$300.00')
    expect(text.endsWith('https://x/cotizacion#t')).toBe(true)
  })
})
