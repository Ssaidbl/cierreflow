import { Link, Navigate } from 'react-router'

import { BrandMark } from '@/components/shared/brand'
import { FullPageLoader } from '@/components/shared/full-page-loader'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/use-auth'

export function HomePage() {
  const { session, isLoading } = useAuth()

  if (isLoading) return <FullPageLoader />
  if (session) return <Navigate to="/app" replace />

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background px-6 text-center text-foreground">
      <BrandMark className="size-12" />
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">CierreFlow</h1>
      <p className="max-w-md text-lg text-muted-foreground">
        Clientes, oportunidades de venta y tareas de tu negocio en un solo lugar.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button asChild size="lg">
          <Link to="/registro">Crear cuenta gratis</Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link to="/login">Iniciar sesión</Link>
        </Button>
      </div>
    </main>
  )
}
