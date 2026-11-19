import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { toUserMessage } from '@/lib/errors'
import { supabase } from '@/lib/supabase'

/** "Cerrar sesión" del menú de la cuenta y de la pantalla de aceptación de los términos. */
export function useSignOut(): () => Promise<void> {
  const navigate = useNavigate()
  return async function signOut() {
    // scope "local": cierra la sesión de este navegador, no la de los demás dispositivos.
    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (error) {
      toast.error(toUserMessage(error))
      return
    }
    // Sin `replace`: si después presiona "atrás", la ruta protegida lo regresa a /login.
    void navigate('/login')
  }
}
