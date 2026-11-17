import { useContext } from 'react'

import { AuthContext, type AuthState } from '@/features/auth/auth-context'

export function useAuth(): AuthState {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth debe usarse dentro de <AuthProvider>')
  return context
}
