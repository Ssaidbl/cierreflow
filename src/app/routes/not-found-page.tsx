import { Link } from 'react-router'

import { SceneMessage } from '@/components/shared/scene-message'
import { Button } from '@/components/ui/button'

export function NotFoundPage() {
  return (
    <>
      <title>Página no encontrada · CierreFlow</title>
      <SceneMessage
        title="No encontramos esta página"
        actions={
          <Button asChild>
            <Link to="/">Volver al inicio</Link>
          </Button>
        }
      >
        <p>Es posible que el enlace esté incompleto o que la página todavía no exista.</p>
      </SceneMessage>
    </>
  )
}
