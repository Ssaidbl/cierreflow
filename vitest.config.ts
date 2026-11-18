import path from 'node:path'
import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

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
        plugins: [cloudflareTest({ wrangler: { configPath: './wrangler.jsonc' } })],
        test: {
          name: 'worker',
          include: ['tests/integration/worker/**/*.test.ts'],
        },
      },
    ],
  },
})
