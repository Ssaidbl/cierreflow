import { useCallback, useSyncExternalStore } from 'react'

import { readLocal, removeLocal, writeLocal } from '@/lib/storage'

// "Ocultar Cómo empezar": una comodidad de cada persona en este navegador (localStorage), por negocio. No es un
// dato del negocio ni da permisos; si el almacenamiento no está disponible, la guía simplemente se muestra.
// Se vuelve a mostrar en Configuración → Preferencias o desde la propia pantalla.

export const gettingStartedHiddenKey = (userId: string, organizationId: string) =>
  `cierreflow.gettingStartedHidden.${userId}.${organizationId}`

const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export function isGettingStartedHidden(userId: string, organizationId: string): boolean {
  return readLocal(gettingStartedHiddenKey(userId, organizationId)) === '1'
}

export function setGettingStartedHidden(userId: string, organizationId: string, hidden: boolean) {
  const key = gettingStartedHiddenKey(userId, organizationId)
  if (hidden) writeLocal(key, '1')
  else removeLocal(key)
  for (const listener of listeners) listener()
}

/** Si la persona ocultó "Cómo empezar" en este negocio, y cómo cambiarlo. Se actualiza en toda la app. */
export function useGettingStartedHidden(userId: string, organizationId: string) {
  const hidden = useSyncExternalStore(
    subscribe,
    () => isGettingStartedHidden(userId, organizationId),
    () => false,
  )
  const setHidden = useCallback(
    (value: boolean) => setGettingStartedHidden(userId, organizationId, value),
    [userId, organizationId],
  )
  return [hidden, setHidden] as const
}
