import path from 'node:path'
import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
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
