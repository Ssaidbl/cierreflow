import {
  AuthApiError,
  AuthPKCECodeVerifierMissingError,
  AuthRetryableFetchError,
  AuthUnknownError,
} from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'

import { AUTH_CONFIG, AUTH_UNAVAILABLE, errorCode, toUserMessage } from '@/lib/errors'

describe('toUserMessage', () => {
  it('traduce errores de Auth por código', () => {
    expect(
      toUserMessage(new AuthApiError('Invalid login credentials', 400, 'invalid_credentials')),
    ).toBe('El correo o la contraseña no son correctos.')
    expect(toUserMessage(new AuthApiError('Password should be…', 422, 'weak_password'))).toBe(
      'La contraseña es muy débil: usa al menos 8 caracteres, con letras y números.',
    )
  })
  it('explica el código de reautenticación inválido', () => {
    expect(
      toUserMessage(
        new AuthApiError('Nonce has expired or is invalid', 422, 'reauthentication_not_valid'),
      ),
    ).toBe('El código no es correcto o ya venció. Revisa tu correo o pide otro.')
  })
  it('reconoce el enlace abierto en otro navegador', () => {
    expect(toUserMessage(new AuthPKCECodeVerifierMissingError())).toBe(
      'Abre el enlace en el mismo navegador donde lo pediste.',
    )
  })
  it('un error de red de Auth dice que no hay conexión', () => {
    expect(toUserMessage(new AuthRetryableFetchError('Failed to fetch', 0))).toMatch(
      /No pudimos conectar/,
    )
  })
  it('un código de Auth desconocido da un mensaje genérico, sin el texto en inglés', () => {
    expect(toUserMessage(new AuthApiError('Something weird', 400, 'something_new'))).toBe(
      'Ocurrió un error inesperado. Intenta de nuevo.',
    )
  })
  it('una falla de configuración de Auth lo dice claro, no como "error inesperado"', () => {
    // Sesión 9B: con el proveedor de correo apagado, el login respondía 422 email_provider_disabled.
    for (const error of [
      new AuthApiError('Email logins are disabled', 422, 'email_provider_disabled'),
      new AuthApiError('Unsupported provider', 400, 'provider_disabled'),
      new AuthApiError('Invalid API key', 401, undefined),
      new AuthApiError('Not found', 404, undefined),
      new AuthUnknownError('Unexpected token < in JSON', new SyntaxError('<html>')),
    ]) {
      expect(toUserMessage(error)).toBe(AUTH_CONFIG)
    }
    expect(AUTH_CONFIG).toMatch(/problema de configuración/)
    expect(AUTH_CONFIG).not.toMatch(/inesperado/)
  })
  it('el servicio de cuentas caído no se confunde con la red de la persona', () => {
    expect(toUserMessage(new AuthRetryableFetchError('Service Unavailable', 503))).toBe(
      AUTH_UNAVAILABLE,
    )
    expect(toUserMessage(new AuthApiError('Something weird', 500, 'unexpected_failure'))).toBe(
      AUTH_UNAVAILABLE,
    )
    expect(toUserMessage(new AuthApiError('Internal', 500, undefined))).toBe(AUTH_UNAVAILABLE)
  })
  it('usa el mensaje propio de nuestras funciones SQL (P0001 y 22023)', () => {
    const message = 'Ya eres propietario de 2 negocios, el máximo permitido.'
    expect(toUserMessage({ code: 'P0001', message, details: null, hint: null })).toBe(message)
    expect(toUserMessage({ code: '22023', message: 'El correo no es válido.' })).toBe(
      'El correo no es válido.',
    )
  })
  it('no muestra mensajes técnicos de Postgres', () => {
    expect(
      toUserMessage({ code: '42501', message: 'new row violates row-level security policy' }),
    ).toBe('No tienes permiso para hacer esto.')
    expect(toUserMessage({ code: '23505', message: 'duplicate key value' })).toBe(
      'Ya existe un registro con esos datos.',
    )
    expect(toUserMessage({ code: 'XX000', message: 'internal' })).toBe(
      'Ocurrió un error inesperado. Intenta de nuevo.',
    )
  })
  it('detecta errores de red de PostgREST y de fetch', () => {
    expect(toUserMessage({ code: '', message: 'TypeError: Failed to fetch' })).toMatch(
      /No pudimos conectar/,
    )
    expect(toUserMessage(new TypeError('Failed to fetch'))).toMatch(/No pudimos conectar/)
  })
  it('cualquier otra cosa da el mensaje genérico', () => {
    expect(toUserMessage(new Error('boom'))).toBe('Ocurrió un error inesperado. Intenta de nuevo.')
    expect(toUserMessage(undefined)).toBe('Ocurrió un error inesperado. Intenta de nuevo.')
  })
})

describe('errorCode', () => {
  it('devuelve el código si existe', () => {
    expect(errorCode(new AuthPKCECodeVerifierMissingError())).toBe('pkce_code_verifier_not_found')
    expect(errorCode({ code: 'P0001' })).toBe('P0001')
    expect(errorCode(new Error('x'))).toBeNull()
  })
})
