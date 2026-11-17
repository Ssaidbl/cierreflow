import { expect, test } from '@playwright/test'

test('la página de inicio carga y muestra el nombre "CierreFlow"', async ({ page }) => {
  await page.goto('/')

  await expect(page).toHaveTitle('CierreFlow')
  await expect(page.getByRole('heading', { level: 1, name: 'CierreFlow' })).toBeVisible()
})

test('una ruta desconocida de la SPA muestra la página de no encontrado', async ({ page }) => {
  const response = await page.goto('/app/x')

  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { name: 'No encontramos esta página' })).toBeVisible()
})
