import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'

// Revisión de seguridad (sesión 9). wrangler.jsonc manda TODO /api/* al Worker (run_worker_first), no solo
// /api/v1/*. Cada prueba afirma el comportamiento SEGURO: si falla, demuestra un hallazgo.
const LIMIT = 60

function fetchAs(ip: string, path: string) {
  return exports.default.fetch(`http://localhost${path}`, { headers: { 'cf-connecting-ip': ip } })
}

describe('Worker fuera de /api/v1', () => {
  it('una ruta /api/* fuera de /api/v1 lleva las cabeceras de seguridad', async () => {
    const res = await fetchAs('203.0.113.40', '/api/otra-cosa')
    expect(res.status).toBe(404)
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN')
  })

  it('el rate limiting también cuenta las rutas /api/* fuera de /api/v1', async () => {
    const ip = '203.0.113.50'
    for (let index = 0; index < LIMIT; index += 1) await fetchAs(ip, `/api/v2/nope-${index}`)
    const blocked = await fetchAs(ip, '/api/v2/nope')
    expect(blocked.status).toBe(429)
  })
})
