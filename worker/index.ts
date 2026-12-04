import { Hono } from 'hono'
import { secureHeaders } from 'hono/secure-headers'

import { rateLimit } from './middleware/rate-limit'
import { payments } from './routes/payments'
import { peyWebhook } from './routes/pey-webhook'
import { publicQuote } from './routes/public-quote'
import { logError } from './services/log'
import type { AppEnv } from './types'

export type { AppEnv } from './types'
// Clase del Durable Object del límite de peticiones: debe exportarse desde el módulo principal.
export { RateLimiter } from './durable-objects/rate-limiter'

// wrangler.jsonc manda TODO /api/* al Worker (run_worker_first), no solo /api/v1/*. Por eso las cabeceras y el
// rate limiting se aplican en la raíz: una ruta como /api/v2/x o /api/x también los lleva (revisión de
// seguridad, sesión 9; antes estaban en el basePath /api/v1 y esas rutas los esquivaban).
const app = new Hono<AppEnv>()

app.use('*', secureHeaders())
// Después de secureHeaders: las respuestas 429 también llevan las cabeceras de seguridad.
app.use('*', rateLimit())

const v1 = new Hono<AppEnv>()
v1.get('/health', (c) => c.json({ status: 'ok' }))
v1.route('/webhooks/pey', peyWebhook)
v1.route('/organizations', payments)
v1.route('/public/quote', publicQuote)
app.route('/api/v1', v1)

app.notFound((c) => c.json({ error: 'not_found', message: 'La ruta solicitada no existe.' }, 404))

app.onError((err, c) => {
  // Sin datos personales: solo nombre, mensaje limpio y ruta (worker/services/log.ts).
  logError(c, err)
  return c.json({ error: 'internal_error', message: 'Ocurrió un error inesperado.' }, 500)
})

export default app
