import { expect, test } from '@playwright/test'

test('la página de inicio carga, muestra "CierreFlow" y lleva a registro e inicio de sesión', async ({
  page,
}) => {
  await page.goto('/')

  await expect(page).toHaveTitle('CierreFlow')
  await expect(page.getByRole('heading', { level: 1, name: 'CierreFlow' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Crear cuenta gratis' })).toHaveAttribute(
    'href',
    '/registro',
  )
  await expect(page.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/login')
})

test('una ruta desconocida muestra la página de no encontrado', async ({ page }) => {
  const response = await page.goto('/no-existe')

  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { name: 'No encontramos esta página' })).toBeVisible()
})

test('sin sesión, /app/... redirige a /login y recuerda a dónde quería ir', async ({ page }) => {
  await page.goto('/app/00000000-0000-4000-8000-000000000000')

  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2F00000000-0000-4000-8000-000000000000$/)
  await expect(page.getByRole('heading', { name: 'Inicia sesión' })).toBeVisible()
})

test('los formularios validan en línea, en español', async ({ page }) => {
  await page.goto('/registro')
  await page.getByLabel('Correo').fill('no-es-correo')
  await page.getByLabel('Contraseña', { exact: true }).fill('solamenteletras')
  await page.getByLabel('Confirma tu contraseña').fill('otra')
  await page.getByLabel('Tu nombre').focus()

  await expect(
    page.getByText('Escribe un correo válido, por ejemplo nombre@negocio.com.'),
  ).toBeVisible()
  await expect(page.getByText('Incluye al menos un número.')).toBeVisible()
  await expect(page.getByText('Las contraseñas no coinciden.')).toBeVisible()
  await expect(page.getByLabel('Correo')).toHaveAttribute('aria-invalid', 'true')
})

test('un error de Supabase se muestra en español y sin códigos técnicos', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Correo').fill('owner.a@example.com')
  await page.getByLabel('Contraseña').fill('ContraseñaIncorrecta1')
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()

  const alert = page.getByRole('alert').filter({ hasText: 'correo o la contraseña' })
  await expect(alert).toHaveText('El correo o la contraseña no son correctos.')
  await expect(page.getByText(/invalid_credentials|Invalid login/)).toHaveCount(0)
})
