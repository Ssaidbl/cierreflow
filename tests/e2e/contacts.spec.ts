import { readFileSync } from 'node:fs'

import type { Page } from '@playwright/test'

import { expect, test } from './support/fixtures'
import { organizationIdFrom, searchInHistory, signIn } from './support/helpers'
import { localSql } from './support/local-db'

// Sesión 4 — contactos. Las pruebas que crean, editan o borran usan su propio negocio (fixture `tenant`, una
// copia de "Taller Demo A" que se borra al terminar); las de solo lectura usan la seed, que nunca se modifica.
const RUN = `E2E ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** Teléfono de CDMX que no choca con la seed ni con otras corridas. */
function uniquePhone(): string {
  const digits = String(Date.now() % 1e8).padStart(8, '0')
  return `55 ${digits.slice(0, 4)} ${digits.slice(4)}`
}

async function openContacts(page: Page) {
  // `exact`: sin él, "Papelera de contactos" también coincide con "Contactos".
  await page.getByRole('link', { name: 'Contactos', exact: true }).first().click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Contactos', exact: true }),
  ).toBeVisible()
}

async function search(page: Page, text: string) {
  await page.getByRole('searchbox', { name: 'Buscar', exact: true }).fill(text)
  // Tras una pausa, la búsqueda pasa al historial del navegador (history.state), nunca a la URL (S9-4).
  await expect.poll(() => searchInHistory(page)).toBe(text.trim())
  expect(new URL(page.url()).searchParams.has('q')).toBe(false)
}

test('crear → buscar → editar → borrar → restaurar (admin)', async ({ page, tenant }) => {
  const firstName = `${RUN} Rocío`
  const email = `${RUN.replace(' ', '.').toLowerCase()}.rocio@example.com`
  const phone = uniquePhone()

  await signIn(page, tenant.admin.email)
  await openContacts(page)

  // Crear.
  await page.getByRole('link', { name: 'Nuevo contacto' }).click()
  await page.getByLabel('Nombre', { exact: true }).fill(firstName)
  await page.getByLabel('Apellidos (opcional)').fill('Ñúñez')
  await page.getByLabel('Correo (opcional)').fill(email.toUpperCase())
  await page.getByLabel('Teléfono (opcional)').fill(phone)
  await page.getByRole('button', { name: 'Guardar contacto' }).click()
  await expect(page.getByText(`Guardamos a ${firstName} Ñúñez.`)).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: `${firstName} Ñúñez` })).toBeVisible()
  // El correo se guarda en minúsculas y el teléfono en E.164 (se muestra legible).
  await expect(page.getByRole('link', { name: email })).toBeVisible()
  await expect(page.getByRole('link', { name: `+52 ${phone}` })).toBeVisible()

  // Nota en el historial.
  await page.getByLabel('Detalle').fill('Pidió cotización de prueba.')
  await page.getByRole('button', { name: 'Agregar al historial' }).click()
  await expect(page.getByText('Guardamos la nota.')).toBeVisible()
  await expect(
    page
      .getByRole('list', { name: 'Registros del historial' })
      .getByText('Pidió cotización de prueba.'),
  ).toBeVisible()

  // Buscar: sin acentos y por teléfono con espacios.
  await openContacts(page)
  await search(page, `${RUN} rocio nunez`)
  await expect(page.getByRole('link', { name: `${firstName} Ñúñez` })).toBeVisible()
  await search(page, phone)
  await expect(page.getByRole('link', { name: `${firstName} Ñúñez` })).toBeVisible()
  await expect(page.getByRole('row')).toHaveCount(2) // encabezado + 1 resultado

  // Editar.
  await page.getByRole('link', { name: `${firstName} Ñúñez` }).click()
  await page.getByRole('link', { name: 'Editar', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Editar contacto' })).toBeVisible()
  await page.getByLabel('Empresa (opcional)').fill('Autopartes E2E')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByText('Guardamos los cambios.')).toBeVisible()
  await expect(page.getByText('Autopartes E2E').first()).toBeVisible()

  // Borrar (a la papelera).
  await page.getByRole('button', { name: 'Eliminar', exact: true }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(
    dialog.getByRole('heading', { name: `¿Eliminar a ${firstName} Ñúñez?` }),
  ).toBeVisible()
  // Avisa que la papelera se vacía sola (private.purge_trash, 30 días).
  await expect(dialog).toContainText('durante 30 días; después se borra definitivamente')
  await dialog.getByRole('button', { name: 'Eliminar contacto' }).click()
  await expect(page.getByText(`Mandamos a ${firstName} Ñúñez a la papelera.`)).toBeVisible()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Contactos', exact: true }),
  ).toBeVisible()
  await search(page, RUN)
  await expect(
    page.getByRole('heading', { name: 'No encontramos contactos con esa búsqueda' }),
  ).toBeVisible()

  // Restaurar desde la papelera.
  await page.getByRole('link', { name: 'Papelera' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Papelera de contactos' })).toBeVisible()
  await expect(page.getByText('Pasados 30 días se borran definitivamente')).toBeVisible()
  // Eliminado hoy → se borra a partir de dentro de 30 días (fecha de la Ciudad de México).
  const purgeDay = new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'medium',
    timeZone: 'America/Mexico_City',
  }).format(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000))
  await expect(page.getByRole('columnheader', { name: 'Se borra a partir del' })).toBeVisible()
  await expect(
    page.getByRole('row', { name: new RegExp(`${firstName} Ñúñez`) }).getByText(purgeDay),
  ).toBeVisible()
  await page.getByRole('button', { name: `Restaurar a ${firstName} Ñúñez` }).click()
  await expect(page.getByText(`Restauramos a ${firstName} Ñúñez.`)).toBeVisible()

  await openContacts(page)
  await search(page, RUN)
  await page.getByRole('link', { name: `${firstName} Ñúñez` }).click()
  // Vuelve con sus datos y su historial.
  await expect(page.getByText('Autopartes E2E').first()).toBeVisible()
  await expect(page.getByText('Pidió cotización de prueba.')).toBeVisible()
})

test('avisa que el contacto ya existe antes de guardar y no lo duplica', async ({
  page,
  tenant,
}) => {
  await signIn(page, tenant.owner.email)
  await page.goto(`/app/${organizationIdFrom(page)}/contactos/nuevo`)
  await page.getByLabel('Nombre', { exact: true }).fill(`${RUN} Duplicado`)
  // Correo de la seed con otras mayúsculas.
  await page.getByLabel('Correo (opcional)').fill('Lucia.Demo@Example.com')

  const alert = page.getByRole('status').filter({ hasText: 'Este contacto ya existe' })
  await expect(alert).toBeVisible()
  await expect(alert.getByRole('link', { name: 'Lucía Demo Hernández' })).toBeVisible()
  await expect(alert).toContainText('con el mismo correo')

  await page.getByRole('button', { name: 'Guardar contacto' }).click()
  await expect(
    page.getByText(
      'No guardamos el contacto porque ya existe otro con el mismo correo o teléfono.',
    ),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/contactos\/nuevo$/)
  expect(
    localSql(`select count(*) from public.contacts where first_name = '${RUN} Duplicado';`),
  ).toBe('0')
})

function localEnv(name: string): string {
  const line = readFileSync('.env.local', 'utf8')
    .split('\n')
    .find((item) => item.startsWith(`${name}=`))
  if (!line) throw new Error(`Falta ${name} en .env.local (pnpm env:local)`)
  return line.slice(name.length + 1).trim()
}

test('un member no puede borrar contactos: ni en la interfaz ni directo contra la API', async ({
  page,
  tenant,
}) => {
  await signIn(page, tenant.member.email)
  const organizationId = organizationIdFrom(page)
  await openContacts(page)
  await expect(page.getByRole('link', { name: 'Papelera' })).toHaveCount(0)

  await search(page, 'lucia demo')
  await page.getByRole('link', { name: 'Lucía Demo Hernández' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Lucía Demo Hernández' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Editar', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Eliminar', exact: true })).toHaveCount(0)
  const contactId = new URL(page.url()).pathname.split('/').pop() ?? ''

  // Saltarse la interfaz: PATCH con la sesión real del member.
  const response = await page.evaluate(
    async ({ url, key, id }) => {
      const storageKey = Object.keys(localStorage).find((item) => /^sb-.+-auth-token$/.test(item))
      const session = JSON.parse(localStorage.getItem(storageKey ?? '') ?? '{}') as {
        access_token?: string
      }
      const result = await fetch(`${url}/rest/v1/contacts?id=eq.${id}`, {
        method: 'PATCH',
        headers: {
          apikey: key,
          Authorization: `Bearer ${session.access_token ?? ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ deleted_at: new Date().toISOString() }),
      })
      return { status: result.status, body: await result.text() }
    },
    {
      url: localEnv('VITE_SUPABASE_URL'),
      key: localEnv('VITE_SUPABASE_PUBLISHABLE_KEY'),
      id: contactId,
    },
  )
  expect(response.status).toBe(403)
  expect(response.body).toContain('42501')
  expect(
    localSql(`select deleted_at is null from public.contacts where id = '${contactId}';`),
  ).toBe('t')

  // La papelera no muestra nada a un member.
  await page.goto(`/app/${organizationId}/contactos/papelera`)
  await expect(
    page.getByRole('heading', {
      name: 'Solo el propietario y los administradores ven la papelera',
    }),
  ).toBeVisible()
})

test('otro negocio no ve los contactos de la Org A', async ({ page }) => {
  const orgA = localSql(`select id from public.organizations where name = 'Taller Demo A';`)
  const contactA = localSql(
    `select id from public.contacts where email = 'lucia.demo@example.com';`,
  )
  await signIn(page, 'owner.b@example.com')
  await page.goto(`/app/${orgA}/contactos`)
  await expect(page.getByRole('heading', { name: 'No tienes acceso' })).toBeVisible()
  await page.goto(`/app/${orgA}/contactos/${contactA}`)
  await expect(page.getByRole('heading', { name: 'No tienes acceso' })).toBeVisible()
  await expect(page.getByText('Lucía')).toHaveCount(0)
})

test('en el celular la lista de contactos no se desborda', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, 'admin.a@example.com')
  await page.goto(`/app/${organizationIdFrom(page)}/contactos`)
  await expect(page.getByRole('link', { name: 'Lucía Demo Hernández' })).toBeVisible()
  // En el celular, el correo se ve debajo del nombre.
  await expect(page.getByText('lucia.demo@example.com').filter({ visible: true })).toBeVisible()
  // Expresión como texto: este tsconfig (Node) no incluye los tipos del DOM.
  const overflow = Number(
    await page.evaluate(
      'document.documentElement.scrollWidth - document.documentElement.clientWidth',
    ),
  )
  expect(overflow).toBeLessThanOrEqual(0)
})
