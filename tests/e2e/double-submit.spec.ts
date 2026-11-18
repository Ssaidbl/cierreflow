import type { Locator, Page, Route } from '@playwright/test'

import { expect, test } from './support/fixtures'
import { signIn } from './support/helpers'
import { localSql } from './support/local-db'

// Envíos repetidos (auditoría de cumplimiento, 2026-11-18): doble clic, Enter repetido o la misma petición
// enviada dos veces por la red no crean duplicados al crear negocio, contacto, oportunidad, tarea ni invitación.
// - En la interfaz: useSubmitOnce (src/hooks/use-submit-once.ts) ignora un envío mientras otro está en curso.
// - En la base: request_id por formulario (migración 20261118200000_idempotent_creates.sql).

const RUN = `E2E-D ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const count = (sql: string) => Number(localSql(sql))
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`

/** Hace lenta la escritura para que los envíos repetidos lleguen mientras la primera sigue en curso. */
async function slowDown(page: Page, url: string) {
  let posts = 0
  await page.route(url, async (route) => {
    if (route.request().method() === 'POST') {
      posts += 1
      await new Promise((r) => setTimeout(r, 600))
    }
    await route.fallback()
  })
  /** Cuántas peticiones de creación mandó el navegador. */
  return () => posts
}

/** Manda la MISMA petición dos veces al servidor y devuelve a la app la respuesta de la segunda. */
async function sendTwice(page: Page, url: string) {
  let replayed = 0
  await page.route(url, async (route: Route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    await route.fetch()
    const second = await route.fetch()
    replayed += 1
    await route.fulfill({ response: second })
  })
  return () => replayed
}

// El tsconfig de las E2E no incluye los tipos del DOM: lo que se usa del <form>, a mano.
type SubmittableForm = { requestSubmit: () => void }

/** Doble clic y, en el mismo instante, cuatro envíos más del formulario (como Enter repetido). */
async function hammer(button: Locator) {
  // El formulario se toma antes: después del primer clic el botón cambia a "Guardando…".
  const form = await button.evaluateHandle(
    (element) => (element as unknown as { form: SubmittableForm | null }).form,
  )
  await button.dblclick()
  await form.evaluate((element) => {
    for (let i = 0; i < 4; i += 1) element?.requestSubmit()
  })
}

test('contacto: doble clic y envíos repetidos guardan uno solo', async ({ page, tenant }) => {
  const name = `${RUN} Contacto`
  await signIn(page, tenant.member.email)
  await page.goto(`/app/${tenant.organizationId}/contactos/nuevo`)
  await page.getByLabel('Nombre', { exact: true }).fill(name)
  const posts = await slowDown(page, '**/rest/v1/contacts*')
  const button = page.getByRole('button', { name: 'Guardar contacto' })
  await hammer(button)

  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await expect(page.getByText(`Guardamos a ${name}.`)).toHaveCount(1)
  expect(posts()).toBe(1)
  expect(count(`select count(*) from public.contacts where first_name = ${literal(name)};`)).toBe(1)
})

test('contacto: la misma petición dos veces por la red no lo duplica', async ({ page, tenant }) => {
  const name = `${RUN} Red`
  await signIn(page, tenant.member.email)
  await page.goto(`/app/${tenant.organizationId}/contactos/nuevo`)
  await page.getByLabel('Nombre', { exact: true }).fill(name)
  await page.getByLabel('Correo (opcional)').fill(`${Date.now().toString(36)}.red@example.com`)
  const replays = await sendTwice(page, '**/rest/v1/contacts?*')
  await page.getByRole('button', { name: 'Guardar contacto' }).click()

  // La segunda respuesta es el rechazo del índice único; la app encuentra el contacto por su request_id.
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  expect(replays()).toBe(1)
  expect(count(`select count(*) from public.contacts where first_name = ${literal(name)};`)).toBe(1)
})

test('oportunidad: doble clic y envíos repetidos guardan una sola', async ({ page, tenant }) => {
  const title = `${RUN} Oportunidad`
  await signIn(page, tenant.member.email)
  await page.goto(`/app/${tenant.organizationId}/oportunidades/nueva`)
  await page.getByLabel('Contacto', { exact: true }).fill('jose demo')
  await page.getByRole('button', { name: 'Elegir a José Demo Martínez' }).click()
  await page.getByLabel('Servicio de interés').fill(title)
  const posts = await slowDown(page, '**/rest/v1/leads*')
  const button = page.getByRole('button', { name: 'Guardar oportunidad' })
  await hammer(button)

  await expect(page.getByText(`Guardamos la oportunidad "${title}".`)).toHaveCount(1)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  expect(posts()).toBe(1)
  expect(count(`select count(*) from public.leads where title = ${literal(title)};`)).toBe(1)
})

test('tarea: doble clic y la petición repetida guardan una sola', async ({ page, tenant }) => {
  const title = `${RUN} Tarea`
  await signIn(page, tenant.member.email)
  await page.goto(`/app/${tenant.organizationId}/tareas`)
  await page.getByRole('button', { name: 'Nueva tarea' }).click()
  const sheet = page.getByRole('dialog', { name: 'Nueva tarea' })
  await sheet.getByLabel('¿Qué hay que hacer?').fill(title)
  await sendTwice(page, '**/rest/v1/rpc/create_task')
  const button = sheet.getByRole('button', { name: 'Crear tarea' })
  await hammer(button)

  await expect(page.getByText(`Creamos la tarea "${title}".`)).toHaveCount(1)
  await expect(sheet).toBeHidden()
  expect(count(`select count(*) from public.tasks where title = ${literal(title)};`)).toBe(1)
})

test('negocio: doble clic y la petición repetida crean uno solo', async ({ page, tenant }) => {
  const name = `${RUN} Negocio`
  try {
    // El admin del negocio de prueba todavía no es dueño de ninguno.
    await signIn(page, tenant.admin.email)
    await page.goto('/app/nuevo')
    await page.getByLabel('Nombre del negocio').fill(name)
    await sendTwice(page, '**/rest/v1/rpc/create_organization')
    const button = page.getByRole('button', { name: 'Crear mi negocio' })
    await hammer(button)

    await expect(page.getByText('¡Listo! Tu negocio está creado.')).toHaveCount(1)
    await expect(page).toHaveURL(/\/app\/[0-9a-f-]{36}$/)
    expect(count(`select count(*) from public.organizations where name = ${literal(name)};`)).toBe(
      1,
    )
  } finally {
    localSql(`delete from public.organizations where name = ${literal(name)};`)
  }
})

test('invitación: doble clic y envíos repetidos crean una sola, sin error', async ({
  page,
  tenant,
}) => {
  const email = `${Date.now().toString(36)}.invitada@example.com`
  // El negocio de prueba está lleno (3 de 3): se libera el lugar del member.
  localSql(`delete from public.organization_members where user_id = ${literal(tenant.member.id)};`)
  await signIn(page, tenant.owner.email)
  await page.goto(`/app/${tenant.organizationId}/equipo`)
  await page.getByLabel('Correo de la persona').fill(email)
  const posts = await slowDown(page, '**/rest/v1/rpc/create_invitation')
  const button = page.getByRole('button', { name: 'Crear enlace de invitación' })
  await hammer(button)

  await expect(page.getByLabel('Enlace de invitación')).toHaveValue(/#token=[0-9a-f]{64}$/)
  await expect(page.getByText('Ya hay una invitación vigente para ese correo.')).toHaveCount(0)
  expect(posts()).toBe(1) // El candado de la interfaz: el navegador manda una sola petición.
  expect(
    count(
      `select count(*) from public.organization_invitations where email_normalized = ${literal(email)};`,
    ),
  ).toBe(1)
})
