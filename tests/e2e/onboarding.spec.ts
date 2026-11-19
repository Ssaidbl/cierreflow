import { expect, test } from '@playwright/test'

import {
  organizationIdFrom,
  tabUntilFocused,
  uniqueEmail,
  waitForEmailLink,
} from './support/helpers'
import { deleteUserByEmail, localSql } from './support/local-db'

// Las cuentas que se registran por la interfaz se borran al terminar cada prueba (con su negocio).
const signedUp: string[] = []
test.afterEach(() => {
  for (const email of signedUp.splice(0)) deleteUserByEmail(email)
})

// ROADMAP sesión 3, criterios 1, 3 y 6: registro → confirmación (Mailpit) → aceptar los Términos y condiciones →
// crear negocio → panel → cerrar sesión → volver atrás → volver a entrar y ver el mismo negocio. Todo con el
// teclado.
test('flujo completo de alta, solo con el teclado', async ({ page, request }) => {
  const email = uniqueEmail('alta')
  signedUp.push(email)
  const password = 'Prueba1234'
  const businessName = `Taller E2E ${Date.now()}`

  // Paso 1: registro.
  await page.goto('/registro')
  await expect(page.getByLabel('Tu nombre')).toBeFocused()
  await page.keyboard.type('Persona de Prueba')
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Correo')).toBeFocused()
  await page.keyboard.type(email)
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Contraseña', { exact: true })).toBeFocused()
  await page.keyboard.type(password)
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Confirma tu contraseña')).toBeFocused()
  await page.keyboard.type(password)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Revisa tu correo' })).toBeVisible()
  await expect(page.getByText(email)).toBeVisible()

  // Paso 2: confirmar desde el correo (leído en Mailpit).
  const link = await waitForEmailLink(request, email, 'Confirma tu correo')
  await page.goto(link)

  // Cuenta nueva: antes de entrar acepta los Términos y condiciones (casilla con Espacio, botón con Enter).
  await expect(
    page.getByRole('heading', { level: 1, name: 'Términos y condiciones' }),
  ).toBeVisible()
  const acceptBox = page.getByRole('checkbox', { name: /Leí y acepto los Términos/ })
  await tabUntilFocused(page, acceptBox)
  await page.keyboard.press('Space')
  await expect(acceptBox).toBeChecked()
  await page.keyboard.press('Tab') // enlace al aviso de privacidad, dentro de la etiqueta
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Aceptar y continuar' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/app\/nuevo$/)
  await expect(page.getByRole('heading', { name: 'Crea tu negocio' })).toBeVisible()

  // Paso 3: crear el negocio.
  await expect(page.getByLabel('Nombre del negocio')).toBeFocused()
  await page.keyboard.type(businessName)
  // El giro viene del catálogo y empieza en "Servicios en general", con sus etapas a la vista.
  const sector = page.getByLabel('Giro del negocio')
  const stages = page.getByTestId('sector-stages-preview')
  await expect(sector).toHaveText('Servicios en general')
  await expect(stages).toHaveText(
    'Etapas: Nuevo → Contactado → Cotización enviada → Negociación → Ganado / Perdido',
  )
  await page.keyboard.press('Tab') // Giro
  await expect(sector).toBeFocused()
  await page.keyboard.press('Enter')
  // Radix abre la lista con el foco en la opción elegida; Inicio lleva a la primera del catálogo.
  await expect(page.getByRole('option', { name: 'Servicios en general' })).toBeFocused()
  // Radix ignora las teclas de los primeros milisegundos mientras posiciona la lista: se presiona la
  // tecla hasta que la opción buscada tenga el foco (revisando antes de cada pulsación).
  async function pressUntilFocused(key: string, name: string) {
    const target = page.getByRole('option', { name })
    await expect(async () => {
      const isFocused = await expect(target)
        .toBeFocused({ timeout: 50 })
        .then(
          () => true,
          () => false,
        )
      if (!isFocused) await page.keyboard.press(key)
      await expect(target).toBeFocused({ timeout: 200 })
    }).toPass()
  }
  await pressUntilFocused('Home', 'Taller automotriz')
  await pressUntilFocused('ArrowDown', 'Clínica estética')
  await page.keyboard.press('Enter')
  await expect(sector).toHaveText('Clínica estética')
  // Al cerrarse la lista, el foco regresa al selector; se espera antes de seguir tabulando.
  await expect(sector).toBeFocused()
  await expect(stages).toHaveText(
    'Etapas: Nuevo → Valoración agendada → Valoración realizada → Cotización enviada → Tratamiento agendado → Ganado / Perdido',
  )
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Ciudad (opcional)')).toBeFocused()
  await page.keyboard.type('Puebla')
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Estado (opcional)')).toBeFocused() // se deja vacío
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Teléfono del negocio (opcional)')).toBeFocused()
  await page.keyboard.type('222 123 4567')
  await page.keyboard.press('Enter')

  // Panel del negocio: /app/<id>.
  await expect(page).toHaveURL(/\/app\/[0-9a-f-]{36}$/)
  const organizationId = organizationIdFrom(page)
  await expect(page.getByText('¡Listo! Tu negocio está creado.')).toBeVisible()
  // Se guardó con el giro elegido.
  expect(localSql(`select sector from public.organizations where id = '${organizationId}';`)).toBe(
    'aesthetic_clinic',
  )
  await expect(page.getByRole('heading', { level: 1, name: 'Hola, Persona' })).toBeVisible()
  await expect(page.getByRole('button', { name: `Negocio activo: ${businessName}` })).toBeVisible()

  // Cerrar sesión con el teclado desde el menú de la cuenta.
  await page.getByRole('button', { name: /^Tu cuenta:/ }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Mi perfil' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Cerrar sesión' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/login$/)

  // Volver atrás no muestra el negocio: redirige a /login.
  await page.goBack()
  await expect(page).toHaveURL(/\/login\?next=/)
  await expect(page.getByRole('heading', { name: 'Inicia sesión' })).toBeVisible()
  await expect(page.getByText(businessName)).toHaveCount(0)

  // Volver a entrar (teclado) y ver el mismo negocio.
  await expect(page.getByLabel('Correo')).toBeFocused()
  await page.keyboard.type(email)
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Contraseña')).toBeFocused()
  await page.keyboard.type(password)
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp(`/app/${organizationId}$`))
  await expect(page.getByRole('button', { name: `Negocio activo: ${businessName}` })).toBeVisible()
})
