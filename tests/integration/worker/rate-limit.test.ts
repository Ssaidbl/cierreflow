import { evictDurableObject, runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'

import app from '../../../worker/index'
import type { AppEnv } from '../../../worker/types'

// Límite de peticiones real del Worker con un Durable Object (docs/ARCHITECTURE.md §5.3): 60 por minuto por IP en
// todo /api/*, y 600 por minuto por IP para los avisos de proveedores (/api/v1/webhooks/*), en un conteo aparte.
// Cada prueba usa su propia IP (documentación: 203.0.113.0/24) para no compartir el contador.
const LIMIT = 60
const WEBHOOK_LIMIT = 600
const testEnv = env as AppEnv['Bindings']

function get(ip: string, path = '/api/v1/health') {
  return exports.default.fetch(`http://localhost${path}`, { headers: { 'cf-connecting-ip': ip } })
}

async function exhaust(ip: string, count = LIMIT) {
  for (let index = 0; index < count; index += 1) {
    const res = await get(ip)
    expect(res.status, `petición ${index + 1}`).toBe(200)
  }
}

describe('límite de peticiones de la API', () => {
  it('deja pasar 60 peticiones por minuto y responde 429 en la siguiente', async () => {
    const ip = '203.0.113.10'
    await exhaust(ip)
    const blocked = await get(ip)
    expect(blocked.status).toBe(429)
    const retryAfter = Number(blocked.headers.get('retry-after'))
    expect(retryAfter).toBeGreaterThanOrEqual(1)
    expect(retryAfter).toBeLessThanOrEqual(60)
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
      await get(ip, `/api/v1/nope-${index}`)
    }
    expect((await get(ip)).status).toBe(429)
  })

  it('el conteo sobrevive a que Cloudflare saque el objeto de memoria', async () => {
    // El binding anterior y un contador en memoria se reiniciaban: con pausas cortas se podía pasar del límite.
    const ip = '203.0.113.40'
    await exhaust(ip, LIMIT / 2)
    await evictDurableObject(testEnv.RATE_LIMITER.getByName(`ip:${ip}`))
    await exhaust(ip, LIMIT / 2)
    expect((await get(ip)).status).toBe(429)
  })

  it('al terminar el minuto el conteo vuelve a empezar', async () => {
    const ip = '203.0.113.50'
    for (let index = 0; index < LIMIT + 1; index += 1) await get(ip)
    expect((await get(ip)).status).toBe(429)
    // Simula que pasó el minuto: la ventana guardada empezó hace 61 s.
    await runInDurableObject(testEnv.RATE_LIMITER.getByName(`ip:${ip}`), (_instance, state) => {
      const window = state.storage.kv.get<{ start: number; count: number }>('window')
      if (!window) throw new Error('No se guardó la ventana del límite')
      state.storage.kv.put('window', { ...window, start: Date.now() - 61_000 })
    })
    expect((await get(ip)).status).toBe(200)
  })

  it('una petición rechazada no alarga el castigo ni escribe en el objeto', async () => {
    const ip = '203.0.113.60'
    await exhaust(ip)
    for (let index = 0; index < 5; index += 1) expect((await get(ip)).status).toBe(429)
    const stored = await runInDurableObject(
      testEnv.RATE_LIMITER.getByName(`ip:${ip}`),
      (_i, state) => state.storage.kv.get<{ start: number; count: number }>('window'),
    )
    expect(stored?.count).toBe(LIMIT)
  })
})

describe('avisos de proveedores (/api/v1/webhooks/*)', () => {
  it('cuentan aparte: una IP que agotó la API todavía puede entregar avisos', async () => {
    const ip = '203.0.113.70'
    await exhaust(ip)
    expect((await get(ip)).status).toBe(429)
    const webhook = await exports.default.fetch('http://localhost/api/v1/webhooks/pey', {
      method: 'POST',
      headers: { 'cf-connecting-ip': ip },
      body: '{}',
    })
    // 401: llegó a la ruta (sin firma válida); no lo frenó el límite.
    expect(webhook.status).toBe(401)
  })

  it('tienen un límite más alto (600 por minuto), para no frenar ráfagas legítimas', async () => {
    const ip = '203.0.113.80'
    for (let index = 0; index < WEBHOOK_LIMIT; index += 1) {
      const res = await get(ip, '/api/v1/webhooks/pey')
      expect(res.status, `aviso ${index + 1}`).not.toBe(429)
    }
    expect((await get(ip, '/api/v1/webhooks/pey')).status).toBe(429)
    expect((await get(ip)).status).toBe(200)
  })

  it('una ruta que solo empieza parecido no usa el límite de avisos', async () => {
    const ip = '203.0.113.90'
    await exhaust(ip)
    expect((await get(ip, '/api/v1/webhooksx')).status).toBe(429)
  })
})

describe('si el limitador falla, la API sigue respondiendo', () => {
  const ip = { 'cf-connecting-ip': '203.0.113.100' }

  it('error del objeto: deja pasar', async () => {
    const broken = {
      getByName: () => ({
        hit: () => Promise.reject(new Error('Durable Object no disponible')),
      }),
    }
    const res = await app.request(
      'http://localhost/api/v1/health',
      { headers: ip },
      { ...testEnv, RATE_LIMITER: broken as unknown as typeof testEnv.RATE_LIMITER },
    )
    expect(res.status).toBe(200)
  })

  it('objeto que no responde: deja pasar después de 2 s', async () => {
    const hung = { getByName: () => ({ hit: () => new Promise(() => {}) }) }
    const started = Date.now()
    const res = await app.request(
      'http://localhost/api/v1/health',
      { headers: ip },
      { ...testEnv, RATE_LIMITER: hung as unknown as typeof testEnv.RATE_LIMITER },
    )
    expect(res.status).toBe(200)
    expect(Date.now() - started).toBeLessThan(3_000)
  })
})
