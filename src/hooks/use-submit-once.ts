import { useCallback, useRef, useState } from 'react'

import { newRequestId } from '@/lib/idempotency'

/**
 * Un solo envío a la vez para un formulario de creación (doble clic, Enter repetido).
 *
 * - `run(task)` ejecuta el envío solo si no hay otro en curso; un segundo envío mientras el primero sigue se
 *   ignora. El candado es una ref, así que se aplica en el mismo instante, antes de que React vuelva a pintar el
 *   botón desactivado.
 * - `requestId` es un UUID fijo para este formulario: la base lo usa para no crear dos veces lo mismo aunque la
 *   petición llegue repetida (reintento después de un corte de red). Migración 20261118200000.
 * - `renewRequestId()` da uno nuevo cuando el mismo formulario se reutiliza para crear otra cosa.
 */
export function useSubmitOnce() {
  const inFlight = useRef(false)
  const [requestId, setRequestId] = useState(newRequestId)

  const run = useCallback(async (task: () => Promise<unknown>): Promise<void> => {
    if (inFlight.current) return
    inFlight.current = true
    try {
      await task()
    } catch {
      // El error ya lo mostró quien envía (onError de la mutación o su propio try/catch); aquí solo se libera
      // el candado para que la persona pueda corregir y volver a intentar.
    } finally {
      inFlight.current = false
    }
  }, [])

  const renewRequestId = useCallback(() => setRequestId(newRequestId()), [])

  return { requestId, run, renewRequestId }
}
