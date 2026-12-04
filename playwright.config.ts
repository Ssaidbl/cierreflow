import { defineConfig, devices } from '@playwright/test'

// E2E_PORT permite correr las pruebas aunque el 4173 esté ocupado (p. ej. por otro `vite preview`, que
// Playwright reutilizaría aunque tenga un build viejo). Los enlaces de los correos funcionan en otro puerto
// porque Supabase Auth acepta un redirect_to con el mismo host que site_url (localhost).
const PORT = Number(process.env.E2E_PORT ?? 4173)
const BASE_URL = `http://localhost:${PORT}`
// Segundo servidor: la misma app con el piloto cerrado activo (VITE_PILOT_MODE, src/lib/pilot.ts), en el
// servidor de desarrollo para no compilar dos veces. Lo usa solo el proyecto "pilot" (tests/e2e/pilot.spec.ts).
const PILOT_PORT = Number(process.env.E2E_PILOT_PORT ?? 5174)
const PILOT_URL = `http://localhost:${PILOT_PORT}`
const PILOT_CONTACT = 'piloto@example.com'

// Las pruebas E2E corren contra el build de producción servido por el Worker
// en workerd (`vite preview` con @cloudflare/vite-plugin). Requieren Supabase local encendido
// (`pnpm db:start`) con la seed cargada (`pnpm db:reset`); los correos se leen de Mailpit.
// Máximo 2 navegadores a la vez (pedido del usuario, sesión 9): con 16 GB y Docker con Supabase local, más
// workers agotaban la memoria y Docker Desktop se apagó dos veces. Se puede bajar a 1 con E2E_WORKERS=1;
// nunca sube de 2.
const WORKERS = Math.min(2, Math.max(1, Number(process.env.E2E_WORKERS ?? 2) || 2))

export default defineConfig({
  testDir: './tests/e2e',
  // Falla la corrida si alguna prueba modificó la seed o dejó datos sin borrar (support/seed-guard.ts).
  globalSetup: './tests/e2e/support/seed-guard.ts',
  fullyParallel: true,
  workers: WORKERS,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: BASE_URL,
    locale: 'es-MX',
    timezoneId: 'America/Mexico_City',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: /pilot\.spec\.ts/,
    },
    {
      name: 'pilot',
      use: { ...devices['Desktop Chrome'], baseURL: PILOT_URL },
      testMatch: /pilot\.spec\.ts/,
    },
  ],
  webServer: [
    {
      // write-e2e-worker-vars: el Worker de las E2E usa SIEMPRE valores de prueba (Supabase local y un doble local de
      // pey), aunque .dev.vars tenga llaves reales. Ninguna E2E puede llamar a api.pey.mx.
      command: `pnpm env:local && pnpm build && node scripts/write-e2e-worker-vars.mjs && pnpm preview --port ${PORT} --strictPort`,
      url: BASE_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `pnpm exec vite --port ${PILOT_PORT} --strictPort`,
      url: PILOT_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        VITE_PILOT_MODE: 'closed',
        VITE_PILOT_CONTACT: PILOT_CONTACT,
        VITE_PILOT_CONTACT_URL: `mailto:${PILOT_CONTACT}`,
      },
    },
  ],
})
