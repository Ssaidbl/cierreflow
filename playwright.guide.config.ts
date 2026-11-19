import { defineConfig } from '@playwright/test'

import base from './playwright.config'

// Capturas de docs/GUIA-USUARIO.md (`pnpm docs:screenshots`): la app local con un negocio de prueba propio que
// se borra al terminar. No es parte de la suite: escribe imágenes en docs/guia-usuario/.
export default defineConfig({
  ...base,
  testDir: './tests/guide',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  projects: [{ name: 'guide', use: { browserName: 'chromium' } }],
  webServer: Array.isArray(base.webServer) ? base.webServer[0] : base.webServer,
})
