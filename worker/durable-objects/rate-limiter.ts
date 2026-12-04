import { DurableObject } from 'cloudflare:workers'

// Un objeto por llave (p. ej. "ip:203.0.113.10"): Cloudflare garantiza que todas las peticiones de esa llave pasan
// por la misma instancia, una a la vez, así que el conteo es exacto (el binding de Rate Limiting no se aplicaba en la
// cuenta Free: docs/DEPLOYMENT.md §4). docs/ARCHITECTURE.md §5.3.
//
// La ventana se guarda en el almacenamiento SQLite del objeto, no en memoria: Cloudflare saca de memoria un objeto
// a los 10 s sin peticiones y, con un contador en memoria, una ráfaga con pausas cortas pasaría del límite.
// Una petición rechazada no escribe nada (en un ataque no se gasta la cuota diaria de escrituras).
//
// shortcut: la última ventana de cada IP queda guardada (unos bytes por IP). Si el almacenamiento llegara a
// importar, borrarla con una alarma al terminar el minuto.

type Window = { start: number; count: number }

export type RateLimitResult = { allowed: boolean; retryAfterSeconds: number }

export class RateLimiter extends DurableObject {
  hit(limit: number, windowMs: number): RateLimitResult {
    const now = Date.now()
    const stored = this.ctx.storage.kv.get<Window>('window')
    // Una ventana del futuro (reloj movido) también se descarta.
    const current =
      stored && stored.start <= now && now - stored.start < windowMs
        ? stored
        : { start: now, count: 0 }
    const retryAfterSeconds = Math.max(1, Math.ceil((current.start + windowMs - now) / 1000))
    if (current.count >= limit) return { allowed: false, retryAfterSeconds }
    this.ctx.storage.kv.put('window', { start: current.start, count: current.count + 1 })
    return { allowed: true, retryAfterSeconds }
  }
}
