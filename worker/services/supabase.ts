import { createClient, type SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '../../src/types/database'
import type { AppEnv } from '../types'

// Clientes de Supabase del Worker (docs/SECURITY.md §5). La URL y la llave publicable son las mismas que usa el
// navegador (públicas, las pone el build de Vite); la llave secreta solo existe como secret del Worker.

const OPTIONS = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
}

const url = () => import.meta.env.VITE_SUPABASE_URL as string
const publishableKey = () => import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string

/** Con el JWT de la persona: todo lo que lea o escriba pasa por la RLS, igual que desde el navegador. */
export function userClient(jwt: string): SupabaseClient<Database> {
  return createClient<Database>(url(), publishableKey(), {
    ...OPTIONS,
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  })
}

/** Con la llave secreta (se salta la RLS). Solo después de verificar la firma del aviso o la membresía. */
export function serviceClient(env: AppEnv['Bindings']): SupabaseClient<Database> | null {
  if (!env.SUPABASE_SECRET_KEY) return null
  return createClient<Database>(url(), env.SUPABASE_SECRET_KEY, OPTIONS)
}
