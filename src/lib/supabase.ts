import { createClient } from '@supabase/supabase-js'

import { env } from '@/lib/env'
import type { Database } from '@/types/database'

export const supabase = createClient<Database>(
  env.VITE_SUPABASE_URL,
  env.VITE_SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      // PKCE (decisión del usuario, 2026-11-17). El código de los enlaces de correo se canjea a mano
      // en /auth/confirmar para poder mostrar un mensaje claro si se abre en otro navegador.
      flowType: 'pkce',
      detectSessionInUrl: false,
      persistSession: true,
      autoRefreshToken: true,
    },
  },
)
