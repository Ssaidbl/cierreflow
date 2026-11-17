import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => {
        // No reintentar errores de permisos o datos (códigos de Postgres/PostgREST); sí los de red.
        if (typeof error === 'object' && 'code' in error) return false
        return failureCount < 2
      },
      refetchOnWindowFocus: false,
    },
  },
})
