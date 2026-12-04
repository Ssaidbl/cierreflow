import type { MiddlewareHandler } from 'hono'

import type { RateLimitResult } from '../durable-objects/rate-limiter'
import { logEvent } from '../services/log'
import type { AppEnv } from '../types'

// Límite de peticiones de todo /api/* (docs/ARCHITECTURE.md §5.3, docs/SECURITY.md §5), con un Durable Object por
// llave (worker/durable-objects/rate-limiter.ts). Exacto y persistente; corre igual en local y en la cuenta Free.
//
// - API: 60 peticiones por minuto por IP, también las rutas inexistentes (no se esquiva con URLs al azar).
// - Avisos de proveedores (/api/v1/webhooks/*): 600 por minuto por IP, en un conteo aparte. Su protección es la
//   firma; el límite solo frena abusos sin bloquear las ráfagas legítimas de un proveedor (INTEGRATIONS.md §1.6).
//
// Qué NO protege: el tráfico directo del navegador a Supabase (otro dominio, con sus propios límites).
// Si el objeto falla o no responde en 2 s, la petición sigue (preferimos una API disponible a una caída por el
// limitador); el evento queda en los logs.

export const RATE_LIMIT_MESSAGE =
  'Hiciste demasiadas solicitudes seguidas. Espera un minuto e intenta de nuevo.'

const WINDOW_MS = 60_000
const API_LIMIT = 60
const WEBHOOK_LIMIT = 600
const TIMEOUT_MS = 2_000

const WEBHOOK_PATH = /^\/api\/v1\/webhooks(?:\/|$)/

/** IP del cliente según Cloudflare. En local (sin Cloudflare enfrente) todas comparten la misma llave. */
function clientIp(header: string | undefined): string {
  return header?.trim() || 'desconocida'
}

export function rateLimit(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const ip = clientIp(c.req.header('cf-connecting-ip'))
    const webhook = WEBHOOK_PATH.test(new URL(c.req.url).pathname)
    const key = webhook ? `webhook:${ip}` : `ip:${ip}`
    const limit = webhook ? WEBHOOK_LIMIT : API_LIMIT

    let outcome: RateLimitResult | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      outcome = await Promise.race([
        c.env.RATE_LIMITER.getByName(key).hit(limit, WINDOW_MS),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS)
        }),
      ])
    } catch (error) {
      logEvent(
        c,
        'rate_limiter_unavailable',
        error instanceof Error ? error.message : String(error),
      )
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }

    if (outcome && !outcome.allowed) {
      c.header('Retry-After', String(outcome.retryAfterSeconds))
      return c.json({ error: 'rate_limited', message: RATE_LIMIT_MESSAGE }, 429)
    }
    await next()
  }
}
