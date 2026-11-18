import { Link, Navigate } from 'react-router'

import { pilot } from '@/lib/pilot'
import { Badge } from '@/components/ui/badge'
import { PilotContactLink } from '@/components/shared/pilot-contact'
import { SceneShell } from '@/components/shared/scene-shell'
import { FullPageLoader } from '@/components/shared/full-page-loader'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/use-auth'

export function HomePage() {
  const { session, isLoading } = useAuth()

  if (isLoading) return <FullPageLoader />
  if (session) return <Navigate to="/app" replace />

  return (
    <SceneShell scene="login" tagline="Tus contactos, oportunidades y tareas, en un solo lugar.">
      <div className="flex w-full max-w-md flex-col gap-6 py-6">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">CierreFlow</h1>
        <p className="text-lg text-pretty text-muted-foreground">
          Contactos, oportunidades de venta y tareas de tu negocio en un solo lugar.
        </p>
        {pilot.closed && (
          <p className="text-pretty" data-testid="pilot-notice">
            <Badge variant="sky" className="mr-2 align-middle">
              Piloto cerrado
            </Badge>
            El acceso es por invitación. ¿Quieres probarlo con tu negocio? Escríbenos a{' '}
            <PilotContactLink />.
          </p>
        )}
        <div className="flex flex-col gap-3 sm:flex-row">
          {!pilot.closed && (
            <Button asChild size="lg">
              <Link to="/registro">Crear cuenta gratis</Link>
            </Button>
          )}
          <Button asChild size="lg" variant={pilot.closed ? 'default' : 'outline'}>
            <Link to="/login">Iniciar sesión</Link>
          </Button>
        </div>
      </div>
    </SceneShell>
  )
}
