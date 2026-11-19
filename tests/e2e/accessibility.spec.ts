import { writeFileSync } from 'node:fs'

import type { Page } from '@playwright/test'

import { type AxeFinding, expectAccessible } from './support/axe'
import { expect, test } from './support/fixtures'
import { signIn } from './support/helpers'
import { localSql } from './support/local-db'

// Escaneo axe (WCAG 2.x A/AA) de las pantallas principales, en escritorio y en celular, con los diálogos
// abiertos. Solo lee: usa la seed ("Taller Demo A", owner.a) sin modificarla. A11Y_REPORT=<archivo> guarda
// todas las violaciones (también las moderadas y menores) para revisarlas.

const findings: AxeFinding[] = []

test.afterAll(() => {
  if (process.env.A11Y_REPORT) {
    writeFileSync(process.env.A11Y_REPORT, JSON.stringify(findings, null, 2), { flag: 'a' })
  }
})

async function scan(page: Page, screen: string) {
  findings.push(...(await expectAccessible(page, screen)))
}

const one = (sql: string) => localSql(sql)
const orgA = () => one(`select id from public.organizations where name = 'Taller Demo A';`)

test('pantallas públicas', async ({ page }) => {
  for (const [path, heading] of [
    ['/', /CierreFlow/],
    ['/login', 'Inicia sesión'],
    ['/registro', /cuenta/i],
    ['/recuperar', /contraseña/i],
    ['/privacidad', /privacidad/i],
    ['/terminos', 'Términos y condiciones'],
    ['/invitacion', /invitaci/i],
    ['/no-existe', /No encontramos/],
  ] as const) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 }).first()).toContainText(heading)
    await scan(page, path)
  }

  // Errores de validación a la vista (mensajes, aria-invalid).
  await page.goto('/login')
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()
  await expect(page.getByText('Escribe tu correo.')).toBeVisible()
  await scan(page, '/login con errores')
})

test('la app, en escritorio', async ({ page }) => {
  test.setTimeout(120_000)
  const org = orgA()
  const contactId = one(
    `select id from public.contacts where organization_id = '${org}' and email = 'jose.demo@example.com';`,
  )
  const leadId = one(
    `select id from public.leads where organization_id = '${org}' and title = 'Afinación mayor (demo)';`,
  )
  await signIn(page, 'owner.a@example.com')
  const base = `/app/${org}`

  for (const [path, screen] of [
    ['', 'Inicio'],
    ['/como-empezar', 'Cómo empezar'],
    ['/contactos', 'Contactos'],
    ['/contactos/nuevo', 'Nuevo contacto'],
    [`/contactos/${contactId}`, 'Ficha del contacto'],
    [`/contactos/${contactId}/editar`, 'Editar contacto'],
    ['/contactos/papelera', 'Papelera de contactos'],
    ['/oportunidades', 'Tablero'],
    ['/oportunidades/lista', 'Lista de oportunidades'],
    ['/oportunidades/nueva', 'Nueva oportunidad'],
    [`/oportunidades/${leadId}`, 'Ficha de la oportunidad'],
    ['/oportunidades/papelera', 'Papelera de oportunidades'],
    ['/tareas', 'Tareas'],
    ['/seguimientos', 'Seguimientos'],
    ['/equipo', 'Equipo'],
    ['/configuracion/negocio', 'Configuración: negocio'],
    ['/configuracion/embudo', 'Configuración: embudo'],
    ['/configuracion/preferencias', 'Configuración: preferencias'],
    ['/configuracion/plan', 'Configuración: plan'],
    ['/configuracion/bitacora', 'Configuración: bitácora'],
    ['/configuracion/integraciones', 'Configuración: integraciones'],
    ['/perfil', 'Mi perfil'],
  ] as const) {
    await page.goto(`${base}${path}`)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    await scan(page, screen)
  }

  // Diálogos y paneles abiertos.
  await page.goto(`${base}/tareas`)
  await page.getByRole('button', { name: 'Nueva tarea' }).click()
  await expect(page.getByRole('dialog', { name: 'Nueva tarea' })).toBeVisible()
  await scan(page, 'Panel "Nueva tarea"')
  await page.keyboard.press('Escape')

  await page.goto(`${base}/contactos/${contactId}`)
  await page.getByRole('button', { name: 'Eliminar', exact: true }).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await scan(page, 'Diálogo "Eliminar contacto"')
  await page.keyboard.press('Escape')

  // Lista desplegable abierta (Radix Select). Mientras está abierta, Radix pone aria-hidden al resto de la
  // página, que conserva enlaces y botones: axe lo reporta como aria-hidden-focus. No es una barrera porque
  // el foco no puede salir de la lista (Tab no lo mueve y Escape lo regresa al campo); eso se comprueba aquí
  // y solo para este caso se excluye esa regla.
  await page.goto(`${base}/configuracion/preferencias`)
  const zone = page.getByRole('combobox', { name: 'Zona horaria del negocio' })
  await zone.click()
  const listbox = page.getByRole('listbox')
  await expect(listbox).toBeVisible()
  await expectAccessible(page, 'Lista de zonas horarias abierta', ['aria-hidden-focus'])
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press('Tab')
    await expect(listbox).toBeVisible()
    expect(
      await page.evaluate<boolean>(
        `Boolean(document.activeElement && document.activeElement.closest('[role="listbox"]'))`,
      ),
    ).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(listbox).toBeHidden()
  await expect(zone).toBeFocused()
})

test('la app, en el celular', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const org = orgA()
  await signIn(page, 'member.a@example.com')
  const base = `/app/${org}`
  for (const [path, screen] of [
    ['', 'Inicio (celular)'],
    ['/contactos', 'Contactos (celular)'],
    ['/oportunidades', 'Tablero (celular)'],
    ['/tareas', 'Tareas (celular)'],
    ['/configuracion', 'Configuración sin permiso (celular)'],
  ] as const) {
    await page.goto(`${base}${path}`)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    await scan(page, screen)
  }
  await page
    .getByRole('button', { name: /menú|barra lateral/i })
    .first()
    .click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await scan(page, 'Menú lateral abierto (celular)')
})
