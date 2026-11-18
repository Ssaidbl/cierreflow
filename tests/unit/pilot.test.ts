import { describe, expect, it } from 'vitest'

import { isValidContactUrl, parsePilotConfig } from '@/lib/pilot-config'

describe('piloto cerrado (VITE_PILOT_*)', () => {
  it('sin VITE_PILOT_MODE el registro funciona como siempre', () => {
    expect(parsePilotConfig({})).toEqual({ closed: false })
    expect(parsePilotConfig({ VITE_PILOT_MODE: '' })).toEqual({ closed: false })
  })
  it('con "closed" y un contacto válido', () => {
    expect(
      parsePilotConfig({
        VITE_PILOT_MODE: 'closed',
        VITE_PILOT_CONTACT: ' hola@ejemplo.com ',
        VITE_PILOT_CONTACT_URL: 'mailto:hola@ejemplo.com',
      }),
    ).toEqual({
      closed: true,
      contactLabel: 'hola@ejemplo.com',
      contactUrl: 'mailto:hola@ejemplo.com',
    })
    expect(
      parsePilotConfig({
        VITE_PILOT_MODE: 'closed',
        VITE_PILOT_CONTACT: 'WhatsApp 55 1234 5678',
        VITE_PILOT_CONTACT_URL: 'https://wa.me/525512345678',
      }),
    ).toMatchObject({ closed: true, contactUrl: 'https://wa.me/525512345678' })
  })
  it('falla si el modo está activo y falta o no sirve el contacto', () => {
    expect(() => parsePilotConfig({ VITE_PILOT_MODE: 'closed' })).toThrow(/VITE_PILOT_CONTACT/)
    expect(() =>
      parsePilotConfig({
        VITE_PILOT_MODE: 'closed',
        VITE_PILOT_CONTACT: 'hola@ejemplo.com',
        VITE_PILOT_CONTACT_URL: 'javascript:alert(1)',
      }),
    ).toThrow(/VITE_PILOT_CONTACT_URL/)
    expect(() => parsePilotConfig({ VITE_PILOT_MODE: 'abierto' })).toThrow(/closed/)
  })
  it('solo acepta mailto con correo o https://wa.me con número', () => {
    expect(isValidContactUrl('mailto:hola@ejemplo.com')).toBe(true)
    expect(isValidContactUrl('https://wa.me/525512345678')).toBe(true)
    for (const url of [
      'mailto:',
      'mailto:no-es-correo',
      'http://wa.me/525512345678',
      'https://wa.me/55',
      'https://wa.me.evil.com/525512345678',
      'https://ejemplo.com',
      'javascript:alert(1)',
    ]) {
      expect(isValidContactUrl(url), url).toBe(false)
    }
  })
})
