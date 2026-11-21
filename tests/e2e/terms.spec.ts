import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { expectAccessible } from './support/axe'
import { SEED_PASSWORD, signIn, tabUntilFocused, uniqueEmail } from './support/helpers'
import { createConfirmedUser, createTenant, deleteUser, localSql } from './support/local-db'

// Términos y condiciones: página pública (/terminos), enlaces legales y la pantalla de aceptación que se muestra
// antes de entrar a la app a quien no ha aceptado la versión vigente.

const VERSION = '2026-11-21.1'
const PREVIOUS_VERSION = '2026-11-19.2'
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

async function logIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(email)
  await page.getByLabel('Contraseña').fill(password)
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
  await expect(page.getByText('Versión del 21 de noviembre de 2026')).toBeVisible()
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
    // Versión 3: sin garantía ni reembolsos; la cancelación aplica al terminar el periodo pagado.
    '3. Pagos y reembolsos',
    'se paga una sola vez y no es reembolsable',
    'No hay reembolso de los periodos ya pagados',
    'La cancelación aplica al terminar el periodo que ya pagaste',
    'no te cobramos el siguiente periodo',
    'Puedes exportar tus datos antes de cancelar',
  ]) {
    await expect(page.getByText(text, { exact: false }).first()).toBeVisible()
  }
  await expect(page.getByText(/garantía de 30 días/i)).toHaveCount(0)
  await expect(page.getByText(/te devolvemos/i)).toHaveCount(0)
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
      'Para usar CierreFlow, lee y acepta los Términos y condiciones (versión del 21 de noviembre de 2026). Si eres propietario de un negocio, también los aceptas en nombre de tu negocio.',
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

test('quien aceptó la versión 2 tiene que aceptar la 3 al entrar: ve qué cambió, acepta y queda registrado', async ({
  page,
}) => {
  // Sin simular nada: la cuenta tiene en la base la aceptación de la versión anterior, como los clientes actuales.
  const user = newUserWithoutTerms('terminos-v2')
  localSql(
    `insert into public.terms_acceptances (user_id, terms_version, accepted_at) values ('${user.id}', '${PREVIOUS_VERSION}', '2026-11-20 10:00:00-06');`,
  )
  await logIn(page, user.email)

  await expect(page).toHaveURL(/\/app$/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Actualizamos los términos' }),
  ).toBeVisible()
  await expect(page.getByText('Qué cambió: Quitamos la garantía de 30 días.')).toBeVisible()
  await expect(
    page.getByText('no hay reembolso de periodos ya pagados', { exact: false }).first(),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Crea tu negocio' })).toHaveCount(0)
  await expectAccessible(page, 'Aceptación de la versión 3 de los términos')

  await acceptBox(page).check()
  await acceptButton(page).click()
  await expect(page.getByText('Gracias. Ya puedes usar CierreFlow.')).toBeVisible()
  await expect(page).toHaveURL(/\/app\/nuevo$/)
  await expect(page.getByRole('heading', { name: 'Crea tu negocio' })).toBeVisible()

  // Se conservan las dos aceptaciones, cada una con su versión.
  expect(
    localSql(
      `select string_agg(terms_version, ',' order by terms_version) from public.terms_acceptances where user_id = '${user.id}';`,
    ),
  ).toBe(`${PREVIOUS_VERSION},${VERSION}`)
})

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

// ── Exportar los datos sin aceptar los términos (/exportar/:orgId) ─────────────────────────────────────────────
// Los términos (secciones 5 y 11) prometen que el negocio puede llevarse sus datos cuando quiera, también si rechaza
// una versión nueva y cancela. Cada prueba usa un negocio propio cuyas tres cuentas NO han aceptado los términos.

const exportSection = (page: Page) => page.getByRole('region', { name: '¿No estás de acuerdo?' })
const exportHeading = (page: Page) =>
  page.getByRole('heading', { level: 1, name: 'Exportar datos' })
const NOT_ALLOWED = 'Solo el propietario o un administrador del negocio pueden exportar sus datos.'

/** Fecha de hoy en la zona del negocio (America/Mexico_City por omisión), AAAA-MM-DD. */
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

const acceptancesOf = (userId: string) =>
  localSql(`select count(*) from public.terms_acceptances where user_id = '${userId}';`)

test('el owner que no acepta los términos descarga los datos de su negocio sin aceptarlos', async ({
  page,
}) => {
  const tenant = createTenant({ acceptTerms: false })
  try {
    const contacts = localSql(
      `select count(*) from public.contacts where organization_id = '${tenant.organizationId}';`,
    )
    await logIn(page, tenant.owner.email, SEED_PASSWORD)
    await expect(gateHeading(page)).toBeVisible()

    // Debajo de los botones: "¿No estás de acuerdo?", el contacto para cancelar y un enlace por negocio.
    const section = exportSection(page)
    await expect(section).toBeVisible()
    await expect(section).toContainText(
      'No necesitas aceptarlos para llevarte tus datos: descarga una copia de tu negocio. Para cancelar, escríbenos a cierreflow.contacto@gmail.com.',
    )
    await expect(
      section.getByRole('link', { name: 'cierreflow.contacto@gmail.com' }),
    ).toHaveAttribute('href', 'mailto:cierreflow.contacto@gmail.com')
    await expectAccessible(page, 'Aceptación de los términos con "¿No estás de acuerdo?"')
    const link = section.getByRole('link', {
      name: `Descargar los datos de ${tenant.organizationName}`,
    })
    await expect(link).toHaveAttribute('href', `/exportar/${tenant.organizationId}`)
    await link.click()

    // La página de exportación, fuera de la aceptación.
    await expect(page).toHaveURL(new RegExp(`/exportar/${tenant.organizationId}$`))
    await expect(exportHeading(page)).toBeVisible()
    await expect(page).toHaveTitle(`Exportar datos · ${tenant.organizationName} · CierreFlow`)
    await expect(acceptButton(page)).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Volver' })).toHaveAttribute('href', '/app')
    await expect(
      page.getByText('Para cancelar tu plan, escríbenos a cierreflow.contacto@gmail.com.'),
    ).toBeVisible()

    const [csv] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Descargar CSV de contactos' }).click(),
    ])
    const slug = tenant.organizationName.toLowerCase().replaceAll(' ', '-')
    expect(csv.suggestedFilename()).toBe(`cierreflow-${slug}-contactos-${today()}.csv`)
    await expect(
      page
        .locator('[data-sonner-toast]')
        .filter({ hasText: `Listo: descargaste ${contacts} contactos.` }),
    ).toBeVisible()
    const lines = readFileSync(await csv.path(), 'utf8')
      .slice(1)
      .split('\r\n')
      .filter(Boolean)
    expect(lines[0]).toBe(
      'Nombre,Apellidos,Correo,Teléfono,Empresa,Puesto,Origen,Responsable,Notas,Creado,Actualizado',
    )
    expect(lines).toHaveLength(Number(contacts) + 1)
    expect(lines.some((line) => line.startsWith('Lucía,Demo Hernández,'))).toBe(true)

    // No se aceptó nada. La bitácora sí registra la exportación (la base verificó el rol).
    expect(acceptancesOf(tenant.owner.id)).toBe('0')
    expect(
      localSql(
        `select count(*) from public.audit_logs where organization_id = '${tenant.organizationId}' and action = 'data_export';`,
      ),
    ).toBe('1')

    // "Volver" lleva otra vez a la aceptación.
    await page.getByRole('link', { name: 'Volver' }).click()
    await expect(page).toHaveURL(/\/app$/)
    await expect(gateHeading(page)).toBeVisible()
    expect(acceptancesOf(tenant.owner.id)).toBe('0')
  } finally {
    tenant.cleanup()
  }
})

test('un member que no acepta los términos no ve la sección y /exportar le explica que no puede', async ({
  page,
}) => {
  const tenant = createTenant({ acceptTerms: false })
  try {
    // Se espera a que lleguen sus membresías para comprobar que, ya cargadas, la sección no aparece.
    const memberships = page.waitForResponse((response) =>
      response.url().includes('/rest/v1/organization_members'),
    )
    await logIn(page, tenant.member.email, SEED_PASSWORD)
    await expect(gateHeading(page)).toBeVisible()
    await memberships
    await expect(acceptButton(page)).toBeVisible()
    await expect(exportSection(page)).toHaveCount(0)
    await expect(page.getByRole('link', { name: /Descargar los datos/ })).toHaveCount(0)

    // Su negocio (es member) y uno que no existe: la misma explicación, sin botones de descarga.
    for (const organizationId of [tenant.organizationId, '00000000-0000-4000-8000-000000000000']) {
      await page.goto(`/exportar/${organizationId}`)
      await expect(page.getByText(NOT_ALLOWED)).toBeVisible()
      await expect(exportHeading(page)).toBeVisible()
      await expect(page.getByRole('button', { name: /Descargar/ })).toHaveCount(0)
      await expect(page.getByRole('link', { name: 'Volver' })).toHaveAttribute('href', '/app')
    }
    await expectAccessible(page, 'Exportar datos: sin permiso')

    // De vuelta en la aceptación (con las membresías ya cargadas), la sección sigue sin aparecer.
    await page.getByRole('link', { name: 'Volver' }).click()
    await expect(gateHeading(page)).toBeVisible()
    await expect(exportSection(page)).toHaveCount(0)
    expect(acceptancesOf(tenant.member.id)).toBe('0')
    expect(
      localSql(
        `select count(*) from public.audit_logs where organization_id = '${tenant.organizationId}' and action = 'data_export';`,
      ),
    ).toBe('0')
  } finally {
    tenant.cleanup()
  }
})

test('/exportar/:orgId pasa el escaneo de accesibilidad (axe) a 1280 y 390 px (admin sin aceptar)', async ({
  page,
}) => {
  const tenant = createTenant({ acceptTerms: false })
  try {
    await logIn(page, tenant.admin.email, SEED_PASSWORD)
    await expect(gateHeading(page)).toBeVisible()
    // Un admin también ve el enlace.
    await expect(
      exportSection(page).getByRole('link', {
        name: `Descargar los datos de ${tenant.organizationName}`,
      }),
    ).toBeVisible()
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport)
      await page.goto(`/exportar/${tenant.organizationId}`)
      await expect(exportHeading(page)).toBeVisible()
      for (const name of [
        'Descargar Excel (.xlsx)',
        'Descargar CSV de contactos',
        'Descargar CSV de oportunidades',
        'Descargar CSV de tareas',
        'Descargar CSV de actividades',
      ]) {
        await expect(page.getByRole('button', { name })).toBeVisible()
      }
      await expectAccessible(page, `Exportar datos sin aceptar los términos (${viewport.width} px)`)
      expect(await horizontalOverflow(page)).toBe(0)
    }
    expect(acceptancesOf(tenant.admin.id)).toBe('0')
  } finally {
    tenant.cleanup()
  }
})
