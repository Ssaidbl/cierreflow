import { expect, test } from '@playwright/test'

import { acceptTerms, signIn, signUp, uniqueEmail, waitForEmailLink } from './support/helpers'
import { deleteUserByEmail } from './support/local-db'

// Las cuentas que se registran por la interfaz se borran al terminar cada prueba (con su negocio).
const signedUp: string[] = []
test.afterEach(() => {
  for (const email of signedUp.splice(0)) deleteUserByEmail(email)
})

test('recuperar la contraseña con el enlace del correo', async ({ browser, request }) => {
  const email = uniqueEmail('recuperar')
  signedUp.push(email)
  const contextSignup = await browser.newContext()
  const signupPage = await contextSignup.newPage()
  await signUp(signupPage, { name: 'Recupera Prueba', email, password: 'Original123' })
  await signupPage.goto(await waitForEmailLink(request, email, 'Confirma tu correo'))
  // Cuenta nueva: acepta los Términos y condiciones antes de entrar.
  await acceptTerms(signupPage)
  await expect(signupPage).toHaveURL(/\/app\/nuevo$/)
  await contextSignup.close()

  // Otro navegador, sin sesión: pide el enlace y lo abre ahí mismo.
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/login')
  await page.getByRole('link', { name: '¿Olvidaste tu contraseña?' }).click()
  // El login también tiene un campo "Correo": se espera a la nueva pantalla antes de escribir.
  await expect(page.getByRole('heading', { name: 'Recupera tu contraseña' })).toBeVisible()
  await page.getByLabel('Correo').fill(email)
  await page.getByRole('button', { name: 'Enviar enlace' }).click()
  await expect(page.getByText(/Si hay una cuenta con ese correo/)).toBeVisible()

  await page.goto(await waitForEmailLink(request, email, 'Restablece tu contraseña'))
  await expect(page.getByRole('heading', { name: 'Elige una contraseña nueva' })).toBeVisible()
  await page.getByLabel('Contraseña nueva', { exact: true }).fill('Nueva12345')
  await page.getByLabel('Confirma la contraseña nueva').fill('Nueva12345')
  await page.getByRole('button', { name: 'Guardar contraseña' }).click()
  await expect(page.getByText('Listo, tu contraseña se actualizó.')).toBeVisible()
  await expect(page).toHaveURL(/\/app\/nuevo$/)
  await context.close()

  // La contraseña nueva funciona.
  const contextLogin = await browser.newContext()
  const loginPage = await contextLogin.newPage()
  await signIn(loginPage, email, 'Nueva12345')
  await expect(loginPage).toHaveURL(/\/app\/nuevo$/)
  await contextLogin.close()
})

test('el enlace de confirmación abierto en otro navegador explica qué hacer (PKCE)', async ({
  browser,
  request,
}) => {
  const email = uniqueEmail('otro-navegador')
  signedUp.push(email)
  const contextSignup = await browser.newContext()
  await signUp(await contextSignup.newPage(), {
    name: 'Otro Navegador',
    email,
    password: 'Prueba1234',
  })
  const link = await waitForEmailLink(request, email, 'Confirma tu correo')
  await contextSignup.close()

  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(link)
  await expect(page.getByRole('heading', { name: 'Tu correo quedó confirmado' })).toBeVisible()
  await page.getByRole('link', { name: 'Iniciar sesión' }).click()
  await expect(page.getByRole('heading', { name: 'Inicia sesión' })).toBeVisible()
  await page.getByLabel('Correo').fill(email)
  await page.getByLabel('Contraseña').fill('Prueba1234')
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()
  // Cuenta nueva: acepta los Términos y condiciones antes de entrar.
  await acceptTerms(page)
  await expect(page).toHaveURL(/\/app\/nuevo$/)
  await context.close()
})

test('un enlace incompleto o vencido muestra un mensaje claro', async ({ page }) => {
  await page.goto(
    '/auth/confirmar?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid',
  )
  await expect(page.getByRole('heading', { name: 'No pudimos usar este enlace' })).toBeVisible()
  await expect(page.getByText('El enlace ya venció o ya se usó. Pide uno nuevo.')).toBeVisible()

  await page.goto('/auth/confirmar?next=%2Frestablecer')
  await expect(
    page.getByText('El enlace está incompleto. Ábrelo de nuevo desde tu correo.'),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: 'Pedir otro enlace' })).toBeVisible()
})
