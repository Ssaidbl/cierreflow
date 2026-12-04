import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

// Variables del Worker SOLO para sus pruebas (tests/integration/worker): la llave secreta de Supabase LOCAL
// (`supabase status`, nunca la de producción) y valores de pey que no son reales. La URL de pey apunta a un
// puerto local cerrado: aunque una prueba olvide sustituir fetch, nada sale hacia api.pey.mx.
function workerTestBindings(): Record<string, string> {
  let secretKey = ''
  try {
    const output = execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    secretKey =
      (JSON.parse(output.slice(output.indexOf('{'))) as { SECRET_KEY?: string }).SECRET_KEY ?? ''
  } catch {
    // Sin Supabase local, las pruebas que lo necesitan fallan con su propio mensaje.
  }
  return {
    SUPABASE_SECRET_KEY: secretKey,
    PEY_API_KEY: 'llave-de-prueba-no-real',
    // Armado en tiempo de ejecución (no es un secreto real): así el escaneo de secretos no lo confunde con uno.
    PEY_WEBHOOK_SECRET: `whsec_${Buffer.from('cierreflow-secreto-de-prueba').toString('base64')}`,
    PEY_API_BASE_URL: 'http://127.0.0.1:9',
    PEY_CHARGES_ENABLED: 'true',
    PEY_MAX_AMOUNT_MXN: '500',
  }
}

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: [
        'src/features/**/schemas.ts',
        'src/features/contacts/{search,errors}.ts',
        'src/features/leads/{rules,errors}.ts',
        'src/features/tasks/{rules,errors}.ts',
        'src/features/follow-ups/channels.ts',
        'src/lib/{errors,phone,safe-redirect,datetime,format}.ts',
      ],
      reporter: ['text'],
      // ROADMAP sesión 3, criterio 7: ≥ 90 % de líneas en los esquemas de autenticación.
      thresholds: {
        'src/features/auth/schemas.ts': { lines: 90 },
      },
    },
    projects: [
      {
        // Pruebas unitarias del frontend y utilidades compartidas (Node).
        resolve: {
          alias: { '@': path.resolve(import.meta.dirname, './src') },
        },
        test: {
          name: 'unit',
          environment: 'node',
          include: ['tests/unit/**/*.test.{ts,tsx}', 'tests/config/**/*.test.ts'],
        },
      },
      {
        // Integración contra Supabase LOCAL (requiere `pnpm db:start` y la seed de `pnpm db:reset`).
        // Usa el código real de src/features/*/api.ts con sesiones de los usuarios de la seed.
        resolve: {
          alias: { '@': path.resolve(import.meta.dirname, './src') },
        },
        test: {
          name: 'db',
          environment: 'node',
          include: ['tests/integration/db/**/*.test.ts'],
          // Solo la URL y la llave publicable de .env.local (`pnpm env:local`); nunca la llave secreta.
          env: loadEnv('test', import.meta.dirname, 'VITE_'),
          testTimeout: 15_000,
          // Todos los archivos usan la misma base y la Org A de la seed: en paralelo, lo que crea uno cambia
          // los conteos de otro (p. ej. el total de contactos). Se ejecutan uno tras otro.
          fileParallelism: false,
        },
      },
      {
        // Pruebas del Worker dentro del runtime real de Workers (workerd).
        plugins: [
          cloudflareTest({
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: { bindings: workerTestBindings() },
          }),
        ],
        test: {
          name: 'worker',
          include: ['tests/integration/worker/**/*.test.ts'],
          testTimeout: 20_000,
        },
      },
    ],
  },
})
