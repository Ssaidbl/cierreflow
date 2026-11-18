import { z } from 'zod'

// Antes del primer parse: CSP sin eval (ver zod-config.ts).
import '@/lib/zod-config'

// Solo valores públicos: la llave secreta de Supabase nunca llega al frontend.
const envSchema = z.object({
  VITE_SUPABASE_URL: z.url(),
  VITE_SUPABASE_PUBLISHABLE_KEY: z.string().startsWith('sb_publishable_'),
})

export const env = envSchema.parse({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
})
