import { Hono } from 'hono'
import { secureHeaders } from 'hono/secure-headers'

import { rateLimit } from './middleware/rate-limit'
import type { AppEnv } from './types'

export type { AppEnv } from './types'

const app = new Hono<AppEnv>().basePath('/api/v1')

app.use('*', secureHeaders())
// Después de secureHeaders: las respuestas 429 también llevan las cabeceras de seguridad.
app.use('*', rateLimit())

app.get('/health', (c) => c.json({ status: 'ok' }))

app.notFound((c) => c.json({ error: 'not_found', message: 'La ruta solicitada no existe.' }, 404))

app.onError((err, c) => {
  console.error(err)
  return c.json({ error: 'internal_error', message: 'Ocurrió un error inesperado.' }, 500)
})

export default app
