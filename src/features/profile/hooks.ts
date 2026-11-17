import { useQuery } from '@tanstack/react-query'

import { useAuth } from '@/features/auth/use-auth'
import { fetchProfile } from '@/features/profile/api'

export const profileQueryKey = (userId: string) => ['profile', userId] as const

export function useProfile() {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  return useQuery({
    queryKey: profileQueryKey(userId),
    queryFn: () => fetchProfile(userId),
    enabled: userId !== '',
  })
}

/** "Ana Pérez" → "AP"; sin nombre, la primera letra del correo. */
export function initialsOf(fullName: string | null | undefined, email: string): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return email.charAt(0).toUpperCase()
  return parts
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')
}
