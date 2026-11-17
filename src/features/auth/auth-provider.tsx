import { useEffect, useState, type ReactNode } from 'react'

import { AuthContext, type AuthState } from '@/features/auth/auth-context'
import { queryClient } from '@/lib/query-client'
import { supabase } from '@/lib/supabase'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, user: null, isLoading: true })

  useEffect(() => {
    let active = true

    void supabase.auth.getSession().then(({ data }) => {
      if (active)
        setState({ session: data.session, user: data.session?.user ?? null, isLoading: false })
    })

    // No se hacen llamadas a Supabase dentro de este callback (lo recomienda la documentación).
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      setState({ session, user: session?.user ?? null, isLoading: false })
      if (event === 'SIGNED_OUT') queryClient.clear()
    })

    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  return <AuthContext value={state}>{children}</AuthContext>
}
