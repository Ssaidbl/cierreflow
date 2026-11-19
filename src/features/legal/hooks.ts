import { useQuery } from '@tanstack/react-query'

import { useAuth } from '@/features/auth/use-auth'
import { getTermsStatus } from '@/features/legal/api'

export const termsStatusQueryKey = (userId: string) => ['terms-status', userId] as const

/** Estado de los Términos y condiciones de la persona con sesión (versión vigente y si ya la aceptó). */
export function useTermsStatus() {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  return useQuery({
    queryKey: termsStatusQueryKey(userId),
    queryFn: getTermsStatus,
    enabled: userId !== '',
  })
}
