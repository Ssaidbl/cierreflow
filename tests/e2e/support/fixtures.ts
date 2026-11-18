import { test as base } from '@playwright/test'

import { createTenant, type Tenant } from './local-db'

/**
 * `tenant`: negocio propio de la prueba (support/local-db.ts → createTenant), que se borra al terminar aunque
 * la prueba falle. Lo usan todas las pruebas que crean, editan o borran datos: la seed nunca se modifica
 * (support/seed-guard.ts lo comprueba al final de la suite).
 */
export const test = base.extend<{ tenant: Tenant }>({
  // eslint-disable-next-line no-empty-pattern
  tenant: async ({}, use) => {
    const tenant = createTenant()
    try {
      await use(tenant)
    } finally {
      tenant.cleanup()
    }
  },
})

export { expect } from '@playwright/test'
