import { isRouteErrorResponse, Link, useRouteError } from 'react-router'

import { NotFoundPage } from '@/app/routes/not-found-page'
import { Button } from '@/components/ui/button'

const RELOAD_FLAG = 'cierreflow.chunkReloadAt'

function isStaleChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : ''
  return /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(
    message,
  )
}

function alreadyReloaded(): boolean {
  try {
    const at = Number(window.sessionStorage.getItem(RELOAD_FLAG))
    return Number.isFinite(at) && Date.now() - at < 60_000
  } catch {
    return true // Sin almacenamiento no hay forma de evitar un ciclo: no se recarga.
  }
}

function markReloaded(): void {
  try {
    window.sessionStorage.setItem(RELOAD_FLAG, String(Date.now()))
  } catch {
    // Se ignora.
  }
}

/** Límite de errores de la app: nunca deja la pantalla en blanco ni muestra detalles técnicos. */
export function RouteErrorPage() {
  const error = useRouteError()
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />

  // Tras un despliegue, una pestaña abierta puede pedir un archivo JS que ya no existe.
  // Se recarga una sola vez para obtener la versión nueva (ARCHITECTURE.md §4.10).
  if (isStaleChunkError(error) && !alreadyReloaded()) {
    markReloaded()
    window.location.reload()
    return null
  }

  if (import.meta.env.DEV) console.error(error)

  return (
    <main
      role="alert"
      className="flex min-h-svh flex-col items-center justify-center gap-4 px-6 text-center"
    >
      <title>Algo salió mal · CierreFlow</title>
      <h1 className="text-2xl font-semibold">Algo salió mal</h1>
      <p className="max-w-md text-muted-foreground">
        Ocurrió un error inesperado. Recarga la página; si sigue pasando, vuelve al inicio.
      </p>
      <div className="flex gap-3">
        <Button onClick={() => window.location.reload()}>Recargar la página</Button>
        <Button asChild variant="outline">
          <Link to="/">Ir al inicio</Link>
        </Button>
      </div>
    </main>
  )
}
