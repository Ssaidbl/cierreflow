import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

import { parsePilotConfig } from './src/lib/pilot-config'

const CONNECT_SRC_PLACEHOLDER = '__SUPABASE_CONNECT_SRC__'

/**
 * Completa la CSP de public/_headers con el origen de Supabase (HTTP y WebSocket).
 * _headers no admite variables, así que el build sustituye el marcador en dist/client/_headers.
 */
function securityHeaders(supabaseUrl: string): Plugin {
  const origin = new URL(supabaseUrl).origin
  const connectSrc = `${origin} ${origin.replace(/^http/, 'ws')}`
  return {
    name: 'cierreflow:security-headers',
    apply: 'build',
    writeBundle(options) {
      if (this.environment.name !== 'client' || !options.dir) return
      const file = path.join(options.dir, '_headers')
      if (!existsSync(file)) throw new Error('Falta public/_headers en el build del cliente.')
      const content = readFileSync(file, 'utf8').replaceAll(CONNECT_SRC_PLACEHOLDER, connectSrc)
      if (content.includes(CONNECT_SRC_PLACEHOLDER) || !content.includes(connectSrc)) {
        throw new Error('No se pudo completar la CSP de _headers con la URL de Supabase.')
      }
      writeFileSync(file, content)
    },
  }
}

const REQUIRED_ENV = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'] as const

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  for (const key of REQUIRED_ENV) {
    if (!env[key]) {
      throw new Error(`Falta ${key}. Con Supabase local encendido, ejecuta \`pnpm env:local\`.`)
    }
  }
  // Piloto cerrado: si se activa, el contacto debe ser válido o el build se detiene (src/lib/pilot.ts).
  parsePilotConfig(env)
  // Defensa: la llave secreta nunca debe llegar al bundle del navegador.
  if (Object.values(env).some((value) => value.startsWith('sb_secret_'))) {
    throw new Error(
      'Una variable VITE_* contiene una llave secreta (sb_secret_…). Quítala: el frontend es público.',
    )
  }

  return {
    plugins: [react(), tailwindcss(), cloudflare(), securityHeaders(env.VITE_SUPABASE_URL)],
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
