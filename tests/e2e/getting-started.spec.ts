import type { Page } from '@playwright/test'

import { ORG_ID_IN_URL, signIn, uniqueEmail } from './support/helpers'
import { createConfirmedUser, deleteUser, localSql } from './support/local-db'
import { expect, test } from './support/fixtures'

// "Cómo empezar" (preparación del piloto): 5 pasos para Owner y Admin, marcados con los datos reales del
// negocio, que se pueden ocultar del menú y volver a mostrar.

const PASSWORD = 'Prueba1234'
const RUN = `${Date.now()}${Math.floor(Math.random() * 1e6)}`
const createdUsers: string[] = []

test.afterAll(() => {
  for (const id of createdUsers) deleteUser(id)
})

// El menú lateral (en escritorio siempre visible).
const menu = (page: Page) => page.locator('[data-sidebar="sidebar"]')
const menuLink = (page: Page) => menu(page).getByRole('link', { name: /Cómo empezar/ })
const step = (page: Page, key: string) => page.getByTestId(`getting-started-step-${key}`)

test('negocio nuevo: 0 de 5 → agrega un contacto y se marca solo → ocultar y volver a mostrar', async ({
  page,
}) => {
  const email = uniqueEmail('empezar')
  createdUsers.push(createConfirmedUser(email, PASSWORD, 'Dueña Empezar E2E'))
  await signIn(page, email, PASSWORD)
  await page.getByLabel('Nombre del negocio').fill(`Barbería Empezar E2E ${RUN}`)
  await page.getByRole('button', { name: 'Crear mi negocio' }).click()
  await page.waitForURL(ORG_ID_IN_URL)
  const org = ORG_ID_IN_URL.exec(new URL(page.url()).pathname)?.[1] ?? ''

  // En el menú, con su avance.
  await expect(page.getByTestId('getting-started-count')).toHaveText('0/5')
  await menuLink(page).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Cómo empezar' })).toBeVisible()
  await expect(page.getByTestId('getting-started-progress')).toHaveText('Llevas 0 de 5 pasos')
  const steps = page.getByRole('list', { name: 'Pasos para empezar' })
  await expect(steps.getByText('(pendiente)')).toHaveCount(5)
  await expect(steps.getByText('(hecho)')).toHaveCount(0)

  // Paso 1 desde su botón, con el formulario real.
  await step(page, 'contacts').getByRole('link', { name: 'Agregar contacto' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Nuevo contacto' })).toBeVisible()
  await page.getByLabel('Nombre', { exact: true }).fill(`Cliente Empezar ${RUN}`)
  await page.getByLabel('Teléfono (opcional)').fill('5512345678')
  await page.getByRole('button', { name: 'Guardar contacto' }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: `Cliente Empezar ${RUN}` }),
  ).toBeVisible()

  await menuLink(page).click()
  await expect(page.getByTestId('getting-started-progress')).toHaveText('Llevas 1 de 5 pasos')
  await expect(step(page, 'contacts')).toContainText('(hecho)')
  await expect(step(page, 'contacts').getByRole('link')).toHaveCount(0)
  await expect(page.getByTestId('getting-started-count')).toHaveText('1/5')
  // Lo siguiente es la oportunidad.
  await expect(step(page, 'leads').getByRole('link', { name: 'Crear oportunidad' })).toBeVisible()

  // Una tarea creada fuera de la pantalla (otra persona, otro dispositivo) también se cuenta.
  localSql(
    `insert into public.tasks (organization_id, title) values ('${org}', 'Tarea E2E empezar');`,
  )
  await page.reload()
  await expect(page.getByTestId('getting-started-progress')).toHaveText('Llevas 2 de 5 pasos')
  await expect(step(page, 'tasks')).toContainText('(hecho)')

  // Ocultar: vuelve al Inicio y desaparece del menú, también después de recargar.
  await page.getByRole('button', { name: 'Ocultar del menú' }).click()
  await page.waitForURL(new RegExp(`/app/${org}$`))
  await expect(page.getByText('Ocultamos "Cómo empezar" del menú.')).toBeVisible()
  await expect(menuLink(page)).toHaveCount(0)
  await page.reload()
  await expect(menu(page).getByRole('link', { name: 'Contactos' })).toBeVisible()
  await expect(menuLink(page)).toHaveCount(0)

  // Volver a mostrar desde Configuración → Preferencias.
  await page.goto(`/app/${org}/configuracion/preferencias`)
  const card = page.getByTestId('getting-started-visibility')
  await expect(card).toContainText('Está oculta del menú')
  await card.getByRole('button', { name: 'Mostrar en el menú' }).click()
  await expect(menuLink(page)).toBeVisible()
  await expect(page.getByTestId('getting-started-count')).toHaveText('2/5')
})

test('negocio con todo hecho: 5 de 5 para el owner y el admin; un member no la ve', async ({
  browser,
  tenant,
}) => {
  const base = `/app/${tenant.organizationId}`
  for (const person of [tenant.owner, tenant.admin]) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await signIn(page, person.email)
    await page.goto(`${base}/como-empezar`)
    await expect(page.getByTestId('getting-started-progress')).toHaveText(
      '¡Listo! Ya hiciste los 5 pasos',
    )
    await expect(
      page.getByRole('list', { name: 'Pasos para empezar' }).getByText('(hecho)'),
    ).toHaveCount(5)
    await expect(page.getByTestId('getting-started-count')).toHaveText('5/5')
    await context.close()
  }

  const context = await browser.newContext()
  const page = await context.newPage()
  await signIn(page, tenant.member.email)
  await page.goto(base)
  await expect(menu(page).getByRole('link', { name: 'Contactos' })).toBeVisible()
  await expect(menuLink(page)).toHaveCount(0)
  await page.goto(`${base}/como-empezar`)
  await expect(
    page.getByRole('heading', { name: 'Solo para el propietario y los administradores' }),
  ).toBeVisible()
  await expect(page.getByTestId('getting-started-progress')).toHaveCount(0)
  await context.close()
})
