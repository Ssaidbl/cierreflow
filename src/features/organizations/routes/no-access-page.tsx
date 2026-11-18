import { Link } from 'react-router'

import { SceneMessage } from '@/components/shared/scene-message'
import { Button } from '@/components/ui/button'

/** Se muestra cuando la URL apunta a un negocio del que el usuario no forma parte. Nunca muestra datos. */
export function NoAccessPage() {
  return (
    <>
      <title>No tienes acceso · CierreFlow</title>
      <SceneMessage
        title="No tienes acceso"
        actions={
          <Button asChild>
            <Link to="/app">Ir a mis negocios</Link>
          </Button>
        }
      >
        <p>
          Este negocio no existe o no formas parte de él. Si crees que es un error, pide a quien lo
          administra que te invite.
        </p>
      </SceneMessage>
    </>
  )
}
