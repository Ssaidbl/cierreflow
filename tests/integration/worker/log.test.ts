import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'

import app from '../../../worker/index'
import { logEvent, scrub } from '../../../worker/services/log'

// Registros sin datos personales (Workers Logs). Lo único que se guarda es lo que escribe worker/services/log.ts.

afterEach(() => {
  vi.restoreAllMocks()
})

describe('scrub', () => {
  it('quita correos, teléfonos, tokens, llaves e identificadores', () => {
    const text = [
      'cliente Lucia.Demo+1@example.com',
      'tel +52 55 1234 5678 y 5512345678',
      `jwt ${'eyJ'}hbGciOiJIUzI1NiJ9.${'eyJ'}zdWIiOiIxIn0.abc-DEF_123`,
      // Se arma al ejecutar: ninguna llave, ni inventada, queda escrita en el repositorio (.gitleaks.toml).
      `llave ${'sb_secret_'}${'EJEMPLO'.repeat(4)}`,
      'Authorization: Bearer abc.def-123',
      'org 73b1d06a-a360-4fb3-9494-60c72a30d15f',
      'token 3f2a9c1d8e7b6a5f4e3d2c1b0a9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a1f',
    ].join(' | ')
    const clean = scrub(text)
    for (const leaked of [
      'Lucia.Demo',
      'example.com',
      '1234 5678',
      '5512345678',
      'eyJ',
      'sb_secret_',
      'abc.def-123',
      '73b1d06a',
      '3f2a9c1d',
    ]) {
      expect(clean).not.toContain(leaked)
    }
    expect(clean).toContain('[correo]')
    expect(clean).toContain('[teléfono]')
    expect(clean).toContain('[token]')
    expect(clean).toContain('[llave]')
    expect(clean).toContain('[id]')
  })

  it('deja el texto técnico útil y recorta lo largo', () => {
    expect(scrub('TypeError: Cannot read properties of undefined')).toBe(
      'TypeError: Cannot read properties of undefined',
    )
    expect(scrub('x'.repeat(500))).toHaveLength(301)
  })
})

describe('un error del Worker queda registrado sin datos personales', () => {
  it('guarda nombre, mensaje limpio, método y ruta; nunca IP, cabeceras ni query string', async () => {
    // Una ruta de prueba que falla con datos personales en el mensaje.
    app.get('/api/v1/__prueba-error/:id', () => {
      throw new Error('No se pudo guardar a ana.perez@example.com (tel. 55 1234 5678)')
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const res = await app.request(
      '/api/v1/__prueba-error/73b1d06a-a360-4fb3-9494-60c72a30d15f?correo=ana.perez%40example.com',
      { headers: { 'cf-connecting-ip': '203.0.113.77', 'user-agent': 'Prueba/1.0' } },
      env,
    )

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({
      error: 'internal_error',
      message: 'Ocurrió un error inesperado.',
    })
    expect(logged).toHaveBeenCalledTimes(1)
    const line = String(logged.mock.calls[0]?.[0])
    expect(JSON.parse(line)).toEqual({
      level: 'error',
      event: 'unhandled_error',
      method: 'GET',
      path: '/api/v1/__prueba-error/[id]',
      error: { name: 'Error', message: 'No se pudo guardar a [correo] (tel. [teléfono])' },
    })
    for (const leaked of ['ana.perez', '203.0.113.77', 'Prueba/1.0', 'correo=', '73b1d06a']) {
      expect(line).not.toContain(leaked)
    }
  })

  it('un evento operativo tampoco guarda la IP', () => {
    const logged = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    logEvent(
      { req: { method: 'POST', url: 'https://x.dev/api/v1/algo?token=secreto' } },
      'rate_limiter_unavailable',
      'fallo desde 203.0.113.9 para pepe@example.com',
    )
    const line = String(logged.mock.calls[0]?.[0])
    expect(JSON.parse(line)).toMatchObject({
      event: 'rate_limiter_unavailable',
      path: '/api/v1/algo',
    })
    expect(line).not.toContain('secreto')
    expect(line).not.toContain('pepe@example.com')
  })
})
