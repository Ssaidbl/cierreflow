import { useEffect } from 'react'
import { useLocation, useSearchParams } from 'react-router'

// Estado de las listas (contactos y oportunidades). Los filtros sin datos personales (origen, etapa,
// responsable, orden, página) viven en la URL: se pueden compartir, recargar y volver con "atrás".
// El término de búsqueda NO: puede ser un nombre, un correo o un teléfono, y la URL se envía al servidor al
// recargar y queda en el historial y en los logs. Va en el estado de la entrada del historial del navegador
// (history.state), que también sobrevive a recargar y a "atrás" pero nunca sale del navegador
// (docs/SECURITY.md §8, S9-4).

type ListState = { q?: unknown } | null

export function useListParams() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const state = location.state as ListState
  const q = typeof state?.q === 'string' ? state.q : ''

  /** `changes.q` va al estado del historial; el resto, a la URL. null o '' borra el valor. */
  function updateParams(changes: Record<string, string | null>, resetPage = true) {
    const nextQ = 'q' in changes ? (changes.q ?? '') : q
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        // Un enlace guardado antes de este cambio puede traer ?q=: se quita de la URL.
        next.delete('q')
        for (const [key, value] of Object.entries(changes)) {
          if (key === 'q') continue
          if (value === null || value === '') next.delete(key)
          else next.set(key, value)
        }
        if (resetPage) next.delete('pagina')
        return next
      },
      { replace: true, state: nextQ ? { q: nextQ } : null },
    )
  }

  // Enlace viejo con ?q=: se quita de la barra de direcciones (y de esta entrada del historial). No se usa
  // para buscar: la lista y el campo de búsqueda empiezan vacíos, igual que con cualquier enlace nuevo.
  const hasLegacyQ = params.has('q')
  useEffect(() => {
    if (hasLegacyQ) updateParams({}, false)
    // Solo al encontrar un ?q= en la URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasLegacyQ])

  return { params, q, updateParams }
}
