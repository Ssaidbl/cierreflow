import type { Session, User } from '@supabase/supabase-js'
import { createContext } from 'react'

export type AuthState = {
  session: Session | null
  user: User | null
  /** true hasta conocer si hay sesión guardada (evita parpadeos y redirecciones prematuras). */
  isLoading: boolean
}

export const AuthContext = createContext<AuthState | null>(null)
