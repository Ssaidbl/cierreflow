import { Hono } from 'hono'
import { secureHeaders } from 'hono/secure-headers'

export type AppEnv = { Bindings: CloudflareBindings }

const app = new Hono<AppEnv>().basePath('/api/v1')

app.use('*', secureHeaders())

app.get('/health', (c) => c.json({ status: 'ok' }))

app.notFound((c) => c.json({ error: 'not_found', message: 'La ruta solicitada no existe.' }, 404))

app.onError((err, c) => {
  console.error(err)
  return c.json({ error: 'internal_error', message: 'Ocurrió un error inesperado.' }, 500)
})

export default app
