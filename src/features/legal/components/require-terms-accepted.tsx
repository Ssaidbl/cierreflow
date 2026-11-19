import { RefreshCwIcon } from 'lucide-react'
import { Outlet } from 'react-router'

import { ErrorState } from '@/components/shared/error-state'
import { FullPageLoader } from '@/components/shared/full-page-loader'
import { Button } from '@/components/ui/button'
import {
  TermsAcceptanceScreen,
  TermsGateShell,
} from '@/features/legal/components/terms-acceptance-screen'
import { useTermsStatus } from '@/features/legal/hooks'
import { TERMS_VERSION } from '@/features/legal/terms-content'

/**
 * Rutas de la app (/app, /app/nuevo y /app/:orgId/...): antes de mostrarlas, la persona debe haber aceptado la
 * versión vigente de los Términos y condiciones. Va dentro de RequireAuth. No cubre /restablecer ni /invitacion.
 * La base lo vuelve a exigir donde importa (p. ej. al asignar un plan, el Owner debe haberlos aceptado).
 */
export function RequireTermsAccepted() {
  const status = useTermsStatus()

  if (status.isPending) return <FullPageLoader />
  if (status.isError) {
    return (
      <div className="flex min-h-svh items-center justify-center">
        <ErrorState error={status.error} onRetry={() => void status.refetch()} />
      </div>
    )
  }
  // La base ya tiene otra versión que la de esta copia de la app (se publicó una nueva): hay que recargar para
  // leer y aceptar el texto vigente.
  if (status.data.currentVersion !== TERMS_VERSION) return <NewVersionScreen />
  if (status.data.acceptedAt) return <Outlet />
  return <TermsAcceptanceScreen status={status.data} />
}

function NewVersionScreen() {
  return (
    <TermsGateShell>
      <title>Hay una versión nueva · CierreFlow</title>
      <div className="flex flex-col items-start gap-4">
        <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
          Hay una versión nueva de CierreFlow
        </h1>
        <p className="max-w-prose text-pretty text-muted-foreground">
          Recarga la página para usar la versión más reciente y leer los Términos y condiciones
          vigentes.
        </p>
        <Button onClick={() => window.location.reload()}>
          <RefreshCwIcon aria-hidden="true" />
          Recargar la página
        </Button>
      </div>
    </TermsGateShell>
  )
}
