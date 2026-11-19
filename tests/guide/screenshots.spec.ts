import { expect, test, type Page } from '@playwright/test'

import { ORG_ID_IN_URL, signIn, uniqueEmail } from '../e2e/support/helpers'
import { createConfirmedUser, createTenant, deleteUser, localSql } from '../e2e/support/local-db'

// Capturas de docs/GUIA-USUARIO.md, tomadas de la app local con datos de prueba (`pnpm docs:screenshots`).
// El negocio se crea con createTenant (copia de los datos de prueba del taller de la seed) y se borra al final.

const OUT = 'docs/guia-usuario'
const BUSINESS = 'Taller Demo (datos de prueba)'

async function shot(page: Page, name: string) {
  // Sin animaciones a medias ni el cursor de texto parpadeando.
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${OUT}/${name}.png`, animations: 'disabled', caret: 'hide' })
}

test('capturas de la guía de usuario', async ({ browser }) => {
  test.setTimeout(120_000)
  const tenant = createTenant()
  localSql(
    `update public.organizations set name = '${BUSINESS}' where id = '${tenant.organizationId}';`,
  )
  try {
    const base = `/app/${tenant.organizationId}`
    const desktop = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      locale: 'es-MX',
      timezoneId: 'America/Mexico_City',
    })
    const page = await desktop.newPage()
    await signIn(page, tenant.owner.email)

    await page.goto(base)
    await expect(page.getByTestId('dashboard-contacts')).toBeVisible()
    await shot(page, '01-inicio')

    await page.goto(`${base}/contactos`)
    await expect(page.getByRole('heading', { level: 1, name: 'Contactos' })).toBeVisible()
    await expect(page.getByText('Lucía Demo Hernández').first()).toBeVisible()
    await shot(page, '03-contactos')

    await page.goto(`${base}/contactos/nuevo`)
    await page.getByLabel('Nombre', { exact: true }).fill('Ramón')
    await page.getByLabel('Apellidos (opcional)').fill('Demo Pérez')
    await page.getByLabel('Teléfono (opcional)').fill('55 1234 5678')
    await shot(page, '04-contacto-nuevo')

    const contactId = localSql(
      `select id from public.contacts where organization_id = '${tenant.organizationId}' and email = 'lucia.demo@example.com';`,
    )
    await page.goto(`${base}/contactos/${contactId}`)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Lucía Demo Hernández' }),
    ).toBeVisible()
    await shot(page, '05-contacto-ficha')

    await page.goto(`${base}/oportunidades/nueva`)
    await expect(page.getByRole('heading', { level: 1, name: 'Nueva oportunidad' })).toBeVisible()
    await shot(page, '06-oportunidad-nueva')

    await page.goto(`${base}/oportunidades`)
    await expect(page.getByText('Mantenimiento de flotilla (demo)').first()).toBeVisible()
    await shot(page, '07-tablero')

    await page.goto(`${base}/seguimientos`)
    await expect(page.getByRole('heading', { level: 1, name: /Seguimientos/ })).toBeVisible()
    await shot(page, '08-seguimientos')

    await page.goto(`${base}/tareas`)
    await expect(page.getByRole('heading', { level: 1, name: /Tareas/ })).toBeVisible()
    await shot(page, '09-tareas')

    await page.goto(`${base}/equipo`)
    await expect(page.getByRole('heading', { level: 1, name: /Equipo/ })).toBeVisible()
    await shot(page, '10-equipo')
    await desktop.close()

    // En el celular: el tablero con "Mover a…".
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: 'es-MX',
      timezoneId: 'America/Mexico_City',
    })
    const mobile = await phone.newPage()
    await signIn(mobile, tenant.owner.email)
    await mobile.goto(`${base}/oportunidades`)
    await expect(mobile.getByText('Afinación mayor (demo)').first()).toBeVisible()
    await shot(mobile, '11-tablero-celular')
    await phone.close()
  } finally {
    tenant.cleanup()
  }
})

test('captura de "Cómo empezar" en un negocio recién creado', async ({ browser }) => {
  const userId = createConfirmedUser(uniqueEmail('guia'), 'Prueba1234', 'Rosa Demo')
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      locale: 'es-MX',
      timezoneId: 'America/Mexico_City',
    })
    const page = await context.newPage()
    const email = localSql(`select email from auth.users where id = '${userId}';`)
    await signIn(page, email, 'Prueba1234')
    await page.getByLabel('Nombre del negocio').fill('Barbería Demo (datos de prueba)')
    await page.getByRole('button', { name: 'Crear mi negocio' }).click()
    await page.waitForURL(ORG_ID_IN_URL)
    const org = ORG_ID_IN_URL.exec(new URL(page.url()).pathname)?.[1] ?? ''
    // Ya registró a un cliente y anotó una tarea: 2 de 5.
    localSql(`
      insert into public.contacts (organization_id, first_name, last_name, phone, created_by)
      values ('${org}', 'Ramón', 'Demo Pérez', '+525512345678', '${userId}');
      insert into public.tasks (organization_id, title, created_by)
      values ('${org}', 'Confirmar cita del sábado (demo)', '${userId}');`)
    await page.goto(`/app/${org}/como-empezar`)
    await expect(page.getByTestId('getting-started-progress')).toHaveText('Llevas 2 de 5 pasos')
    await shot(page, '02-como-empezar')
    await context.close()
  } finally {
    deleteUser(userId)
  }
})
