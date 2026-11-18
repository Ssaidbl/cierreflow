import type { MiddlewareHandler } from 'hono'

import { logEvent } from '../services/log'
import type { AppEnv } from '../types'

// Rate limiting de todo /api/* (sesión 9, S9-2) con el binding de Cloudflare (docs/ARCHITECTURE.md §7, docs/SECURITY.md §5).
//
// Qué protege: las rutas del Worker (hoy /api/v1/health; mañana webhooks e integraciones) contra ráfagas desde
// una misma IP: 60 peticiones por minuto. Qué NO protege: el tráfico directo del navegador a Supabase (Auth y
// la API de datos), que va a otro dominio y usa los límites de Supabase.
//
// El binding es aproximado (cada ubicación de Cloudflare cuenta por su lado y los conteos se sincronizan
// después): sirve para frenar abusos, no como contador exacto. Si el binding falla, la petición sigue
// (preferimos que la API responda a que se caiga por el limitador); el error queda en los logs.

export const RATE_LIMIT_MESSAGE =
  'Hiciste demasiadas solicitudes seguidas. Espera un minuto e intenta de nuevo.'

/** IP del cliente según Cloudflare. En local (sin Cloudflare enfrente) todas comparten la misma llave. */
function clientKey(header: string | undefined): string {
  return `ip:${header?.trim() || 'desconocida'}`
}

export function rateLimit(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    let allowed = true
    try {
      const outcome = await c.env.API_RATE_LIMITER.limit({
        key: clientKey(c.req.header('cf-connecting-ip')),
      })
      allowed = outcome.success
    } catch (error) {
      logEvent(
        c,
        'rate_limiter_unavailable',
        error instanceof Error ? error.message : String(error),
      )
    }
    if (!allowed) {
      c.header('Retry-After', '60')
      return c.json({ error: 'rate_limited', message: RATE_LIMIT_MESSAGE }, 429)
    }
    await next()
  }
}
