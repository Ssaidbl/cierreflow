import path from 'node:path'
import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/features/**/schemas.ts', 'src/lib/{errors,phone,safe-redirect}.ts'],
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
