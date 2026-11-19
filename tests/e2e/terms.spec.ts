import { expect, test, type Page } from '@playwright/test'

import { expectAccessible } from './support/axe'
import { SEED_PASSWORD, signIn, tabUntilFocused, uniqueEmail } from './support/helpers'
import { createConfirmedUser, deleteUser, localSql } from './support/local-db'

// Términos y condiciones: página pública (/terminos), enlaces legales y la pantalla de aceptación que se muestra
// antes de entrar a la app a quien no ha aceptado la versión vigente.

const VERSION = '2026-11-19'
const PASSWORD = 'Prueba1234'
const createdUsers: string[] = []

test.afterEach(() => {
  for (const id of createdUsers.splice(0)) deleteUser(id)
})

/** Cuenta nueva que todavía no acepta los términos. */
function newUserWithoutTerms(prefix: string): { id: string; email: string } {
  const email = uniqueEmail(prefix)
  const id = createConfirmedUser(email, PASSWORD, 'Persona Términos E2E', { acceptTerms: false })
  createdUsers.push(id)
  return { id, email }
}

async function logIn(page: Page, email: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(email)
  await page.getByLabel('Contraseña').fill(PASSWORD)
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()
}

const gateHeading = (page: Page) =>
  page.getByRole('heading', { level: 1, name: 'Términos y condiciones' })
const acceptButton = (page: Page) => page.getByRole('button', { name: 'Aceptar y continuar' })
const acceptBox = (page: Page) =>
  page.getByRole('checkbox', {
    name: 'Leí y acepto los Términos y condiciones y el Aviso de privacidad',
  })

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate<number>(
    'document.documentElement.scrollWidth - document.documentElement.clientWidth',
  )
}

test('/terminos sin sesión: texto completo, versión, franja de borrador y contacto', async ({
  page,
}) => {
  await page.goto('/terminos')
  await expect(page).toHaveTitle('Términos y condiciones · CierreFlow')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Términos y condiciones' }),
  ).toBeVisible()
  await expect(page.getByText('Versión del 19 de noviembre de 2026')).toBeVisible()
  const draft = page.getByTestId('terms-draft')
  await expect(draft).toContainText('Borrador pendiente de revisión legal')
  await expect(draft).toContainText('todavía no revisa un abogado')
  await expect(draft.getByRole('link', { name: 'cierreflow.contacto@gmail.com' })).toHaveAttribute(
    'href',
    'mailto:cierreflow.contacto@gmail.com',
  )
  for (const text of [
    'Narciso Said Garrido Ortiz',
    '$699 MXN',
    '$990 MXN',
    '$799 MXN',
    'Monterrey, Nuevo León',
  ]) {
    await expect(page.getByText(text, { exact: false }).first()).toBeVisible()
  }
  await expect(page.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/login')
})

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`/terminos pasa el escaneo de accesibilidad (axe) a ${viewport.width} px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await page.goto('/terminos')
    await expect(
      page.getByRole('heading', { level: 1, name: 'Términos y condiciones' }),
    ).toBeVisible()
    await expectAccessible(page, `/terminos (${viewport.width} px)`)
    expect(await horizontalOverflow(page)).toBe(0)
  })
}

test('los enlaces legales están en la portada, el login y dentro de la app', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Términos y condiciones' })).toHaveAttribute(
    'href',
    '/terminos',
  )
  await expect(page.getByRole('link', { name: 'Aviso de privacidad' })).toHaveAttribute(
    'href',
    '/privacidad',
  )
  await page.getByRole('link', { name: 'Términos y condiciones' }).click()
  await expect(page).toHaveURL(/\/terminos$/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Términos y condiciones' }),
  ).toBeVisible()

  await page.goto('/login')
  await expect(page.getByRole('link', { name: 'Términos y condiciones' })).toHaveAttribute(
    'href',
    '/terminos',
  )
  await expect(page.getByRole('link', { name: 'Aviso de privacidad' })).toHaveAttribute(
    'href',
    '/privacidad',
  )

  // Dentro de la app, al pie de cada pantalla; se abren en otra pestaña para no perder lo que se hacía.
  await signIn(page, 'owner.a@example.com', SEED_PASSWORD)
  const legal = page.getByRole('navigation', { name: 'Información legal' })
  const terms = legal.getByRole('link', {
    name: 'Términos y condiciones (se abre en otra pestaña)',
  })
  const privacy = legal.getByRole('link', { name: 'Aviso de privacidad (se abre en otra pestaña)' })
  await expect(terms).toHaveAttribute('href', '/terminos')
  await expect(terms).toHaveAttribute('target', '_blank')
  await expect(privacy).toHaveAttribute('href', '/privacidad')
  await expect(privacy).toHaveAttribute('target', '_blank')

  // Con sesión, /terminos también se puede leer.
  await page.goto('/terminos')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Términos y condiciones' }),
  ).toBeVisible()
})

test('cuenta nueva: no entra a la app hasta aceptar los términos, solo con el teclado, y queda registrado', async ({
  page,
}) => {
  const user = newUserWithoutTerms('terminos')
  await logIn(page, user.email)

  // La pantalla de aceptación: título, versión, borrador, texto completo con desplazamiento y enlaces.
  await expect(page).toHaveURL(/\/app$/)
  await expect(gateHeading(page)).toBeVisible()
  await expect(page).toHaveTitle('Términos y condiciones · CierreFlow')
  await expect(
    page.getByText(
      'Para usar CierreFlow, lee y acepta los Términos y condiciones (versión del 19 de noviembre de 2026). Si eres propietario de un negocio, también los aceptas en nombre de tu negocio.',
    ),
  ).toBeVisible()
  await expect(page.getByTestId('terms-draft')).toContainText(
    'Borrador pendiente de revisión legal',
  )
  const text = page.getByRole('region', { name: 'Texto de los Términos y condiciones' })
  await expect(text).toContainText('Narciso Said Garrido Ortiz')
  await expect(text).toContainText('$699 MXN')
  const openTab = page.getByRole('link', { name: 'Abrir en otra pestaña' })
  await expect(openTab).toHaveAttribute('href', '/terminos')
  await expect(openTab).toHaveAttribute('target', '_blank')
  await expect(
    page.getByRole('navigation', { name: 'Información legal' }).getByRole('link'),
  ).toHaveCount(2)
  await expect(page.getByRole('link', { name: 'Contactos' })).toHaveCount(0)

  // Ninguna ruta de la app se salta la pantalla.
  for (const path of ['/app/nuevo', '/app/00000000-0000-4000-8000-000000000000/contactos']) {
    await page.goto(path)
    await expect(gateHeading(page)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Crea tu negocio' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'No tienes acceso' })).toHaveCount(0)
  }

  // Solo con el teclado: enviar sin marcar la casilla avisa y lleva el foco a la casilla.
  await page.goto('/app')
  await expect(gateHeading(page)).toBeVisible()
  await tabUntilFocused(page, acceptButton(page))
  await page.keyboard.press('Enter')
  await expect(page.getByText('Marca la casilla para continuar.')).toBeVisible()
  await expect(acceptBox(page)).toBeFocused()
  await expect(acceptBox(page)).toHaveAttribute('aria-invalid', 'true')
  expect(
    localSql(`select count(*) from public.terms_acceptances where user_id = '${user.id}';`),
  ).toBe('0')

  await page.keyboard.press('Space')
  await expect(acceptBox(page)).toBeChecked()
  await expect(page.getByText('Marca la casilla para continuar.')).toHaveCount(0)
  // Tab: primero el enlace al aviso de privacidad (en la etiqueta de la casilla), luego el botón.
  await page.keyboard.press('Tab')
  await expect(
    page.locator('form').getByRole('link', { name: 'Aviso de privacidad' }),
  ).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(acceptButton(page)).toBeFocused()
  await page.keyboard.press('Enter')

  // Sigue a donde iba: sin negocio, a "Crea tu negocio".
  await expect(page.getByText('Gracias. Ya puedes usar CierreFlow.')).toBeVisible()
  await expect(page).toHaveURL(/\/app\/nuevo$/)
  await expect(page.getByRole('heading', { name: 'Crea tu negocio' })).toBeVisible()

  // La base guardó exactamente una aceptación, de la versión vigente.
  expect(
    localSql(
      `select terms_version || '|' || (accepted_at > now() - interval '5 minutes') from public.terms_acceptances where user_id = '${user.id}';`,
    ),
  ).toBe(`${VERSION}|true`)

  // Al salir y volver a entrar ya no se pide.
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await logIn(page, user.email)
  await expect(page).toHaveURL(/\/app\/nuevo$/)
  await expect(page.getByRole('heading', { name: 'Crea tu negocio' })).toBeVisible()
  await expect(acceptButton(page)).toHaveCount(0)
})

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`la pantalla de aceptación pasa el escaneo de accesibilidad (axe) a ${viewport.width} px y permite cerrar sesión`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    const user = newUserWithoutTerms(`terminos-a11y-${viewport.width}`)
    await logIn(page, user.email)
    await expect(gateHeading(page)).toBeVisible()
    await expect(acceptButton(page)).toBeVisible()
    await expectAccessible(page, `Aceptación de los términos (${viewport.width} px)`)
    expect(await horizontalOverflow(page)).toBe(0)

    // Con el error a la vista.
    await acceptButton(page).click()
    await expect(page.getByText('Marca la casilla para continuar.')).toBeVisible()
    await expectAccessible(page, `Aceptación de los términos con error (${viewport.width} px)`)

    // "Cerrar sesión" sin aceptar: vuelve al login y no queda nada registrado.
    await page.getByRole('button', { name: 'Cerrar sesión' }).click()
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: 'Inicia sesión' })).toBeVisible()
    expect(
      localSql(`select count(*) from public.terms_acceptances where user_id = '${user.id}';`),
    ).toBe('0')
  })
}

test('si la persona aceptó una versión anterior, se le dice qué cambió', async ({ page }) => {
  // La base solo tiene una versión: se simula la respuesta del estado (no se acepta nada).
  await page.route('**/rest/v1/rpc/get_terms_status', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      json: [
        {
          current_version: VERSION,
          summary: 'Agregamos la sección de exportación de datos (prueba).',
          accepted_at: null,
          previously_accepted: true,
        },
      ],
    })
  })
  await signInToGate(page)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Actualizamos los términos' }),
  ).toBeVisible()
  await expect(
    page.getByText('Qué cambió: Agregamos la sección de exportación de datos (prueba).'),
  ).toBeVisible()
  await expect(page).toHaveTitle('Actualizamos los términos · CierreFlow')

  // Si la base rechaza la aceptación (p. ej. los términos cambiaron mientras leía), se dice en español y la
  // pantalla sigue ahí. Respuesta simulada: no se escribe nada en la base.
  const updated =
    'Los términos se actualizaron. Vuelve a cargar la página para leer la versión vigente.'
  await page.route('**/rest/v1/rpc/accept_terms', (route) =>
    route.fulfill({
      status: 400,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ code: '22023', details: null, hint: null, message: updated }),
    }),
  )
  await acceptBox(page).check()
  await acceptButton(page).click()
  await expect(page.getByRole('alert').filter({ hasText: updated })).toBeVisible()
  await expect(acceptButton(page)).toBeEnabled()
  await expect(page.getByText('Gracias. Ya puedes usar CierreFlow.')).toHaveCount(0)
})

test('si la base ya tiene una versión más nueva que la app, pide recargar la página', async ({
  page,
}) => {
  await page.route('**/rest/v1/rpc/get_terms_status', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      json: [
        {
          current_version: '2099-01-01',
          summary: 'Versión futura (prueba).',
          accepted_at: null,
          previously_accepted: true,
        },
      ],
    })
  })
  await signInToGate(page)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Hay una versión nueva de CierreFlow' }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Recargar la página' })).toBeVisible()
  await expect(acceptButton(page)).toHaveCount(0)
  await expectAccessible(page, 'Versión nueva de los términos')
})

/** Entra con una cuenta de la seed (ya aceptó) para ver la pantalla con el estado simulado. */
async function signInToGate(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill('member.a@example.com')
  await page.getByLabel('Contraseña').fill(SEED_PASSWORD)
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()
  await expect(page).toHaveURL(/\/app$/)
}
