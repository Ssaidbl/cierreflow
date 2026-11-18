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

test('si Auth está mal configurado, el login lo dice claro y no "error inesperado"', async ({
  page,
}) => {
  // La respuesta real de producción en la sesión 9B, con el proveedor de correo apagado.
  await page.route('**/auth/v1/token?grant_type=password', (route) =>
    route.fulfill({
      status: 422,
      contentType: 'application/json',
      // Mismas cabeceras que GoTrue: sin `expose-headers`, el navegador no deja leer la versión de la API.
      headers: {
        'access-control-allow-origin': '*',
        'access-control-expose-headers': 'X-Total-Count, Link, X-Supabase-Api-Version',
        'x-supabase-api-version': '2024-01-01',
      },
      body: JSON.stringify({
        code: 'email_provider_disabled',
        message: 'Email logins are disabled',
      }),
    }),
  )
  await page.goto('/login')
  await page.getByLabel('Correo').fill('owner.a@example.com')
  await page.getByLabel('Contraseña').fill('Contrasena123')
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()

  await expect(page.getByRole('alert').filter({ hasText: 'configuración' })).toContainText(
    'El inicio de sesión no está disponible por un problema de configuración de CierreFlow.',
  )
  await expect(page.getByText(/error inesperado|email_provider_disabled|disabled/)).toHaveCount(0)
})

test('el aviso de privacidad se abre desde la portada y el login, marcado como borrador', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Aviso de privacidad' }).click()
  await expect(page).toHaveURL(/\/privacidad$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Aviso de privacidad' })).toBeVisible()
  await expect(page.getByTestId('privacy-draft')).toContainText(
    'Borrador pendiente de revisión legal',
  )
  // Lo que exige el borrador: datos de los clientes de cada negocio, Estados Unidos, 12 meses y ARCO.
  for (const text of [
    'Respecto de ellos, el negocio es el responsable',
    'Estados Unidos',
    'se borra automáticamente a los 12 meses',
    '(derechos ARCO)',
  ]) {
    await expect(page.getByText(text, { exact: false }).first()).toBeVisible()
  }
  await page.goto('/login')
  await expect(page.getByRole('link', { name: 'Aviso de privacidad' })).toHaveAttribute(
    'href',
    '/privacidad',
  )
})
