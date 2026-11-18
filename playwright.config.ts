import { defineConfig, devices } from '@playwright/test'

// E2E_PORT permite correr las pruebas aunque el 4173 esté ocupado (p. ej. por otro `vite preview`, que
// Playwright reutilizaría aunque tenga un build viejo). Los enlaces de los correos funcionan en otro puerto
// porque Supabase Auth acepta un redirect_to con el mismo host que site_url (localhost).
const PORT = Number(process.env.E2E_PORT ?? 4173)
const BASE_URL = `http://localhost:${PORT}`

// Las pruebas E2E corren contra el build de producción servido por el Worker
// en workerd (`vite preview` con @cloudflare/vite-plugin). Requieren Supabase local encendido
// (`pnpm db:start`) con la seed cargada (`pnpm db:reset`); los correos se leen de Mailpit.
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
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
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `pnpm env:local && pnpm build && pnpm preview --port ${PORT} --strictPort`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
