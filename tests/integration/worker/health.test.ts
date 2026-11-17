import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'

describe('API v1', () => {
  it('GET /api/v1/health responde 200 con {"status":"ok"}', async () => {
    const res = await exports.default.fetch('http://localhost/api/v1/health')

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({ status: 'ok' })
  })

  it('aplica cabeceras de seguridad', async () => {
    const res = await exports.default.fetch('http://localhost/api/v1/health')

    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN')
  })

  it('una ruta inexistente responde 404 en JSON', async () => {
    const res = await exports.default.fetch('http://localhost/api/v1/nope')

    expect(res.status).toBe(404)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({
      error: 'not_found',
      message: 'La ruta solicitada no existe.',
    })
  })
})
