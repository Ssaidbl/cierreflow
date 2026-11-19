import { readFileSync } from 'node:fs'

import type { Page } from '@playwright/test'
import readXlsxFile from 'read-excel-file/node'

import { expectAccessible } from './support/axe'
import { expect, test } from './support/fixtures'
import { signIn } from './support/helpers'
import { localSql, type Tenant } from './support/local-db'

// Exportar datos (Configuración → Exportar datos): src/features/data-export y public.export_* /
// public.start_data_export (migración 20261119200000). Cada prueba usa su propio negocio (fixture `tenant`: 5
// contactos, 6 oportunidades, 5 tareas y su historial) que se borra al terminar.

const DATE_TIME = /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/

/** Cuántos registros tiene el negocio de prueba (no hay nada en la papelera). */
function countsOf(tenant: Tenant) {
  const count = (table: string) =>
    Number(
      localSql(
        `select count(*) from public.${table} where organization_id = '${tenant.organizationId}';`,
      ),
    )
  return {
    contacts: count('contacts'),
    leads: count('leads'),
    tasks: count('tasks'),
    activities: count('activities'),
  }
}

/** "5 contactos, 6 oportunidades, 5 tareas y 2 actividades" (como lo escriben el toast y la bitácora). */
function summary({ contacts, leads, tasks, activities }: ReturnType<typeof countsOf>): string {
  const of = (value: number, singular: string, plural: string) =>
    `${value} ${value === 1 ? singular : plural}`
  return `${of(contacts, 'contacto', 'contactos')}, ${of(leads, 'oportunidad', 'oportunidades')}, ${of(tasks, 'tarea', 'tareas')} y ${of(activities, 'actividad', 'actividades')}`
}

/** "taller-e2e-<tag>": el slug del nombre del negocio de prueba ("Taller E2E <tag>"). */
const slugOf = (tenant: Tenant) => tenant.organizationName.toLowerCase().replaceAll(' ', '-')

/** Fecha de hoy en la zona del negocio (America/Mexico_City por omisión), AAAA-MM-DD. */
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

async function openExport(page: Page, organizationId: string) {
  await page.goto(`/app/${organizationId}/configuracion`)
  await page
    .getByRole('navigation', { name: 'Secciones de configuración' })
    .getByRole('link', { name: 'Exportar datos' })
    .click()
  await expect(page).toHaveURL(new RegExp(`/app/${organizationId}/configuracion/exportar$`))
  await expect(page.getByRole('heading', { level: 2, name: 'Exportar datos' })).toBeVisible()
}

const toast = (page: Page, text: string | RegExp) =>
  page.locator('[data-sonner-toast]').filter({ hasText: text })

test('el owner descarga el Excel con 4 hojas y el CSV de contactos; la bitácora lo registra', async ({
  page,
  tenant,
}) => {
  const counts = countsOf(tenant)
  await signIn(page, tenant.owner.email)
  await openExport(page, tenant.organizationId)
  await expect(page.getByText('No incluye lo que está en la papelera.')).toBeVisible()

  // Excel: un libro con las cuatro hojas.
  const [xlsx] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Descargar Excel (.xlsx)' }).click(),
  ])
  expect(xlsx.suggestedFilename()).toBe(`cierreflow-${slugOf(tenant)}-${today()}.xlsx`)
  await expect(toast(page, `Listo: descargaste ${summary(counts)}.`)).toBeVisible()
  const sheets = await readXlsxFile(await xlsx.path())
  expect(sheets.map((sheet) => sheet.sheet)).toEqual([
    'Contactos',
    'Oportunidades',
    'Tareas',
    'Actividades',
  ])
  const [contacts, leads, tasks, activities] = sheets.map((sheet) => sheet.data)
  expect(contacts?.[0]).toEqual([
    'Nombre',
    'Apellidos',
    'Correo',
    'Teléfono',
    'Empresa',
    'Puesto',
    'Origen',
    'Responsable',
    'Notas',
    'Creado',
    'Actualizado',
  ])
  expect(leads?.[0]).toEqual([
    'Oportunidad',
    'Cliente',
    'Teléfono del cliente',
    'Etapa',
    'Estado',
    'Valor (MXN)',
    'Próximo seguimiento',
    'Cerrada el',
    'Motivo de pérdida',
    'Responsable',
    'Creada',
    'Actualizada',
  ])
  expect(tasks?.[0]).toEqual([
    'Tarea',
    'Descripción',
    'Estado',
    'Prioridad',
    'Vence',
    'Completada el',
    'Cliente',
    'Oportunidad',
    'Responsables',
    'Creada por',
    'Creada',
  ])
  expect(activities?.[0]).toEqual([
    'Tipo',
    'Fecha',
    'Descripción',
    'Cliente',
    'Oportunidad',
    'Registrada por',
    'Registrada el',
  ])
  expect([contacts, leads, tasks, activities].map((rows) => (rows?.length ?? 0) - 1)).toEqual([
    counts.contacts,
    counts.leads,
    counts.tasks,
    counts.activities,
  ])

  // Un contacto conocido, con las etiquetas en español. En Excel los textos van en celdas de texto, sin el apóstrofo
  // del CSV (docs/SECURITY.md §7): el teléfono se lee tal cual.
  const lucia = contacts?.find((row) => row[2] === 'lucia.demo@example.com')
  expect(lucia?.slice(0, 9)).toEqual([
    'Lucía',
    'Demo Hernández',
    'lucia.demo@example.com',
    '+52 55 1111 0001',
    'Transportes Demo',
    'Gerente de flota',
    'Recomendación',
    'Olga Demo (Owner A)',
    'Contacto de prueba.',
  ])
  expect(String(lucia?.[9])).toMatch(DATE_TIME)
  // La oportunidad ganada: estado en palabras y valor como número.
  const won = leads?.find((row) => row[0] === 'Servicio de suspensión (demo)')
  expect(won?.slice(1, 6)).toEqual([
    'Lucía Demo Hernández',
    '+52 55 1111 0001',
    'Ganado',
    'Ganada',
    8000,
  ])
  expect(String(won?.[7])).toMatch(DATE_TIME)
  expect(activities?.map((row) => row[0])).toContain('Nota')

  // CSV de contactos: UTF-8 con BOM, títulos y una fila por contacto.
  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Descargar CSV de contactos' }).click(),
  ])
  expect(csv.suggestedFilename()).toBe(`cierreflow-${slugOf(tenant)}-contactos-${today()}.csv`)
  await expect(toast(page, `Listo: descargaste ${counts.contacts} contactos.`)).toBeVisible()
  const text = readFileSync(await csv.path(), 'utf8')
  expect(text.startsWith('\uFEFF')).toBe(true)
  const lines = text.slice(1).split('\r\n').filter(Boolean)
  expect(lines[0]).toBe(
    'Nombre,Apellidos,Correo,Teléfono,Empresa,Puesto,Origen,Responsable,Notas,Creado,Actualizado',
  )
  expect(lines).toHaveLength(counts.contacts + 1)
  expect(lines.find((line) => line.startsWith('Lucía,'))).toMatch(
    /^Lucía,Demo Hernández,lucia\.demo@example\.com,'\+52 55 1111 0001,Transportes Demo,Gerente de flota,Recomendación,Olga Demo \(Owner A\),Contacto de prueba\.,\d{2}\/\d{2}\/\d{4} \d{2}:\d{2},/,
  )

  // Bitácora: dos renglones con solo los conteos, en "Todo" y en "Datos del negocio y plan".
  for (const filter of ['', '?tipo=negocio']) {
    await page.goto(`/app/${tenant.organizationId}/configuracion/bitacora${filter}`)
    const entries = page.getByTestId('audit-entry')
    await expect(
      entries.filter({ hasText: `Exportó datos a Excel: ${summary(counts)}` }),
    ).toHaveCount(1)
    await expect(
      entries.filter({ hasText: `Exportó a CSV: ${counts.contacts} contactos` }),
    ).toHaveCount(1)
  }
})

test('el admin también exporta (CSV de tareas)', async ({ page, tenant }) => {
  const counts = countsOf(tenant)
  await signIn(page, tenant.admin.email)
  await openExport(page, tenant.organizationId)
  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Descargar CSV de tareas' }).click(),
  ])
  expect(csv.suggestedFilename()).toBe(`cierreflow-${slugOf(tenant)}-tareas-${today()}.csv`)
  await expect(toast(page, `Listo: descargaste ${counts.tasks} tareas.`)).toBeVisible()
  const lines = readFileSync(await csv.path(), 'utf8')
    .split('\r\n')
    .filter(Boolean)
  expect(lines[0]).toBe(
    '\uFEFFTarea,Descripción,Estado,Prioridad,Vence,Completada el,Cliente,Oportunidad,Responsables,Creada por,Creada',
  )
  expect(lines).toHaveLength(counts.tasks + 1)
})

test('mientras se prepara, el avance está en el botón y los demás esperan; si algo falla, no se descarga nada', async ({
  page,
  tenant,
}) => {
  await signIn(page, tenant.owner.email)
  await openExport(page, tenant.organizationId)
  let downloads = 0
  page.on('download', () => {
    downloads += 1
  })
  // Los contactos tardan un poco (para ver el avance) y las oportunidades fallan.
  await page.route('**/rest/v1/rpc/export_contacts', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fallback()
  })
  await page.route('**/rest/v1/rpc/export_leads', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'XX000', message: 'falla simulada', details: null, hint: null }),
    }),
  )

  await page.getByRole('button', { name: 'Descargar Excel (.xlsx)' }).click()
  const busy = page.getByRole('button', { name: 'Preparando…', exact: true })
  await expect(busy).toBeVisible()
  await expect(busy).toHaveAttribute('aria-busy', 'true')
  await expect(
    page.getByRole('status').filter({ hasText: 'Descargando el archivo de Excel' }),
  ).toHaveCount(1)
  for (const name of ['contactos', 'oportunidades', 'tareas', 'actividades']) {
    await expect(page.getByRole('button', { name: `Descargar CSV de ${name}` })).toBeDisabled()
  }

  await expect(
    toast(page, 'No se descargó nada. Ocurrió un error inesperado. Intenta de nuevo.'),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Descargar Excel (.xlsx)' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Descargar CSV de contactos' })).toBeEnabled()
  expect(downloads).toBe(0)
  // Como no se descargó nada, la bitácora no dice que se exportó.
  expect(
    localSql(
      `select count(*) from public.audit_logs where organization_id = '${tenant.organizationId}' and action = 'data_export';`,
    ),
  ).toBe('0')
})

test('un member no tiene acceso: sin enlace y, por URL, la explicación de Configuración', async ({
  page,
  tenant,
}) => {
  await signIn(page, tenant.member.email)
  await expect(page.getByRole('link', { name: 'Configuración', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Exportar datos' })).toHaveCount(0)

  await page.goto(`/app/${tenant.organizationId}/configuracion/exportar`)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Solo para el propietario y los administradores' }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Descargar Excel (.xlsx)' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Descargar CSV/ })).toHaveCount(0)
})

test('accesibilidad y teclado en escritorio y en el celular', async ({ page, tenant }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await signIn(page, tenant.owner.email)
  await openExport(page, tenant.organizationId)
  // Sin ninguna violación (tampoco moderate ni minor).
  expect(await expectAccessible(page, 'Configuración: exportar datos')).toEqual([])

  // Con el teclado: el botón de Excel se alcanza con Tab y se activa con Enter.
  const xlsxButton = page.getByRole('button', { name: 'Descargar Excel (.xlsx)' })
  await xlsxButton.focus()
  await expect(xlsxButton).toBeFocused()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Enter'),
  ])
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/)
  // Al terminar, el foco sigue en el botón y los demás vuelven a estar disponibles.
  await expect(page.getByRole('button', { name: 'Descargar CSV de contactos' })).toBeEnabled()
  await expect(xlsxButton).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Descargar CSV de contactos' })).toBeFocused()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await expect(page.getByRole('heading', { level: 2, name: 'Exportar datos' })).toBeVisible()
  expect(await expectAccessible(page, 'Configuración: exportar datos (celular)')).toEqual([])
  const overflow = await page.evaluate<number>(
    'document.documentElement.scrollWidth - document.documentElement.clientWidth',
  )
  expect(overflow, 'desplazamiento horizontal a 390 px').toBeLessThanOrEqual(0)
  for (const name of ['contactos', 'oportunidades', 'tareas', 'actividades']) {
    await expect(page.getByRole('button', { name: `Descargar CSV de ${name}` })).toBeVisible()
  }
})
