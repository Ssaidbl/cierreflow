import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'

// ROADMAP sesión 8, criterio 5: al superar el límite configurado (60 por minuto por IP), /api/v1/* responde 429
// con un mensaje en español. Cada prueba usa su propia IP (documentación: 203.0.113.0/24) para no compartir
// el contador.
const LIMIT = 60

function get(ip: string) {
  return exports.default.fetch('http://localhost/api/v1/health', {
    headers: { 'cf-connecting-ip': ip },
  })
}

describe('rate limiting de la API', () => {
  it('deja pasar 60 peticiones por minuto y responde 429 en la siguiente', async () => {
    const ip = '203.0.113.10'
    for (let index = 0; index < LIMIT; index += 1) {
      const res = await get(ip)
      expect(res.status, `petición ${index + 1}`).toBe(200)
    }
    const blocked = await get(ip)
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get('retry-after')).toBe('60')
    expect(blocked.headers.get('content-type')).toContain('application/json')
    expect(blocked.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await blocked.json()).toEqual({
      error: 'rate_limited',
      message: 'Hiciste demasiadas solicitudes seguidas. Espera un minuto e intenta de nuevo.',
    })
  })

  it('el límite es por IP: otra IP sigue pasando', async () => {
    const ip = '203.0.113.20'
    for (let index = 0; index < LIMIT + 1; index += 1) await get(ip)
    expect((await get(ip)).status).toBe(429)
    expect((await get('203.0.113.21')).status).toBe(200)
  })

  it('también cuenta las rutas inexistentes (no se puede esquivar con URLs al azar)', async () => {
    const ip = '203.0.113.30'
    for (let index = 0; index < LIMIT; index += 1) {
      await exports.default.fetch(`http://localhost/api/v1/nope-${index}`, {
        headers: { 'cf-connecting-ip': ip },
      })
    }
    expect((await get(ip)).status).toBe(429)
  })
})
