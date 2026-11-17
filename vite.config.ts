import path from 'node:path'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const REQUIRED_ENV = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'] as const

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  for (const key of REQUIRED_ENV) {
    if (!env[key]) {
      throw new Error(`Falta ${key}. Con Supabase local encendido, ejecuta \`pnpm env:local\`.`)
    }
  }
  // Defensa: la llave secreta nunca debe llegar al bundle del navegador.
  if (Object.values(env).some((value) => value.startsWith('sb_secret_'))) {
    throw new Error(
      'Una variable VITE_* contiene una llave secreta (sb_secret_…). Quítala: el frontend es público.',
    )
  }

  return {
    plugins: [react(), tailwindcss(), cloudflare()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    server: {
      port: 5173,
      strictPort: true,
    },
    preview: {
      port: 4173,
      strictPort: true,
    },
  }
})
