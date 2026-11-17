import { ShieldXIcon } from 'lucide-react'
import { Link } from 'react-router'

import { BrandMark } from '@/components/shared/brand'
import { Button } from '@/components/ui/button'

/** Se muestra cuando la URL apunta a un negocio del que el usuario no forma parte. Nunca muestra datos. */
export function NoAccessPage() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-5 bg-muted/40 px-6 text-center">
      <title>No tienes acceso · CierreFlow</title>
      <BrandMark />
      <ShieldXIcon className="size-10 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-2xl font-semibold">No tienes acceso</h1>
      <p className="max-w-md text-muted-foreground">
        Este negocio no existe o no formas parte de él. Si crees que es un error, pide a quien lo
        administra que te invite.
      </p>
      <Button asChild>
        <Link to="/app">Ir a mis negocios</Link>
      </Button>
    </main>
  )
}
