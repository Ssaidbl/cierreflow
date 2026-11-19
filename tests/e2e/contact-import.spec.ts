import { readFileSync } from 'node:fs'

import type { Page } from '@playwright/test'
import { readSheet } from 'read-excel-file/node'
import writeXlsxFile from 'write-excel-file/node'

import { expectAccessible } from './support/axe'
import { expect, test } from './support/fixtures'
import { signIn } from './support/helpers'
import { localSql } from './support/local-db'

// Importar contactos desde CSV y Excel (.xlsx): src/features/contacts/routes/contact-import-page.tsx y
// public.import_contacts (migración 20261119100000). Cada prueba usa su propio negocio (fixture `tenant`, con
// Lucía Demo: lucia.demo@example.com / +525511110001) que se borra al terminar.

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const mail = (name: string) => `e2e.import.${name}.${RUN}@example.com`
const count = (sql: string) => Number(localSql(sql))
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Escanea la pantalla en escritorio y a 390 px (sin desplazamiento horizontal) y vuelve a escritorio. */
async function scanBoth(page: Page, screen: string) {
  await expectAccessible(page, screen)
  await page.setViewportSize({ width: 390, height: 844 })
  await expectAccessible(page, `${screen} (celular)`)
  const overflow = await page.evaluate<number>(
    'document.documentElement.scrollWidth - document.documentElement.clientWidth',
  )
  expect(overflow, `desplazamiento horizontal en "${screen}" a 390 px`).toBeLessThanOrEqual(0)
  await page.setViewportSize({ width: 1280, height: 720 })
}

async function openImport(page: Page, organizationId: string) {
  await page.goto(`/app/${organizationId}/contactos`)
  await page.getByRole('link', { name: 'Importar', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Importar contactos' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Sube tu archivo' })).toBeVisible()
}

/** Cuenta las importaciones reales (no las revisiones) que manda el navegador y las hace lentas. */
async function watchImports(page: Page) {
  let realImports = 0
  await page.route('**/rest/v1/rpc/import_contacts', async (route) => {
    const body = route.request().postDataJSON() as { p_dry_run?: boolean } | null
    if (body?.p_dry_run === false) {
      realImports += 1
      await new Promise((resolve) => setTimeout(resolve, 600))
    }
    await route.fallback()
  })
  return () => realImports
}

test('CSV: columnas reconocidas, revisión 2/2/2, importar con doble clic, filas con error y bitácora', async ({
  page,
  tenant,
}) => {
  const csv = [
    'Nombre,Apellidos,Correo,Teléfono,Origen',
    `Ana,Importada,${mail('ana')},55 1111 0091,Recomendación`, // fila 2: lista
    `Beto,Importado,${mail('beto')},,`, // fila 3: lista
    'Lucía,Repetida,LUCIA.DEMO@example.com,,', // fila 4: ya existe (correo)
    `Ana bis,,${mail('ana')},,`, // fila 5: duplicada en el archivo (fila 2)
    `,Sin nombre,${mail('sin.nombre')},,`, // fila 6: sin nombre
    'Carla,,correo-invalido,,', // fila 7: correo no válido
  ].join('\r\n')

  await signIn(page, tenant.admin.email)
  await openImport(page, tenant.organizationId)
  await scanBoth(page, 'Importar contactos: subir archivo')

  await page.getByLabel('Archivo de Excel (.xlsx) o CSV').setInputFiles({
    name: 'clientes.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(`\uFEFF${csv}\r\n`, 'utf8'),
  })

  // Paso 2: las columnas se reconocen por su título.
  await expect(
    page.getByRole('heading', { level: 2, name: 'Relaciona las columnas' }),
  ).toBeVisible()
  await expect(page.getByTestId('import-file-summary')).toContainText('clientes.csv')
  await expect(page.getByTestId('import-file-summary')).toContainText('6 filas con datos')
  await expect(page.getByRole('combobox', { name: 'Nombre' })).toContainText('Columna A · Nombre')
  await expect(page.getByRole('combobox', { name: 'Apellidos (opcional)' })).toContainText(
    'Columna B · Apellidos',
  )
  await expect(page.getByRole('combobox', { name: 'Correo (opcional)' })).toContainText(
    'Columna C · Correo',
  )
  await expect(page.getByRole('combobox', { name: 'Teléfono (opcional)' })).toContainText(
    'Columna D · Teléfono',
  )
  await expect(page.getByRole('combobox', { name: 'Origen (opcional)' })).toContainText(
    'Columna E · Origen',
  )
  await expect(page.getByRole('combobox', { name: 'Empresa (opcional)' })).toContainText(
    'No importar',
  )
  await scanBoth(page, 'Importar contactos: relacionar columnas')

  // Paso 3: la base revisa sin guardar nada.
  await page.getByRole('button', { name: 'Revisar filas' }).click()
  await expect(
    page.getByRole('heading', { level: 2, name: 'Revisa antes de importar' }),
  ).toBeVisible()
  await expect(page.getByTestId('import-ready-value')).toHaveText('2')
  await expect(page.getByTestId('import-duplicates-value')).toHaveText('2')
  await expect(page.getByTestId('import-invalid-value')).toHaveText('2')
  await expect(page.getByTestId('import-plan')).toHaveText(
    'Tu plan permite hasta 500 contactos. Tienes 5 y este archivo agregaría 2.',
  )
  const rows = page.getByTestId('import-row')
  await expect(rows).toHaveCount(6)
  const statusOf = (name: string) => rows.filter({ hasText: name }).first()
  await expect(statusOf('Ana Importada')).toContainText('Lista')
  await expect(statusOf('Beto Importado')).toContainText('Lista')
  await expect(statusOf('Lucía Repetida')).toContainText(
    'Ya existe en tus contactos (mismo correo)',
  )
  await expect(statusOf('Ana bis')).toContainText(
    'Duplicada en el archivo (igual a la fila 2, por correo)',
  )
  await expect(statusOf('Sin nombre')).toContainText('Error: el nombre es obligatorio')
  await expect(statusOf('Carla')).toContainText('Error: correo no válido')
  expect(
    count(
      `select count(*) from public.contacts where organization_id = '${tenant.organizationId}';`,
    ),
  ).toBe(5)
  await scanBoth(page, 'Importar contactos: revisar')

  // Paso 4: doble clic → una sola importación.
  const realImports = await watchImports(page)
  await page.getByRole('button', { name: 'Importar 2 contactos' }).dblclick()
  await expect(page.getByRole('heading', { level: 2, name: 'Resultado' })).toBeVisible()
  await expect(page.getByText('Importamos 2 contactos.')).toHaveCount(1)
  await expect(page.getByTestId('import-imported-value')).toHaveText('2')
  await expect(page.getByTestId('import-skipped-duplicates-value')).toHaveText('2')
  await expect(page.getByTestId('import-skipped-invalid-value')).toHaveText('2')
  expect(realImports()).toBe(1)
  await scanBoth(page, 'Importar contactos: resultado')

  // Filas con error: columnas originales + Motivo.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Descargar filas con error' }).click(),
  ])
  expect(download.suggestedFilename()).toBe('clientes-filas-con-error.csv')
  const errorsFile = readFileSync(await download.path(), 'utf8')
  const lines = errorsFile
    .replace(/^\uFEFF/, '')
    .trim()
    .split('\r\n')
  expect(lines[0]).toBe('Nombre,Apellidos,Correo,Teléfono,Origen,Motivo')
  expect(lines).toHaveLength(5)
  expect(errorsFile).toContain(
    'Lucía,Repetida,LUCIA.DEMO@example.com,,,Ya existe en tus contactos (mismo correo)',
  )
  expect(errorsFile).toContain('Duplicada en el archivo (igual a la fila 2, por correo)')
  expect(errorsFile).toContain('Error: el nombre es obligatorio')
  expect(errorsFile).toContain('Carla,,correo-invalido,,,Error: correo no válido')

  // En la base: una sola importación registrada y los 2 contactos nuevos.
  expect(
    count(
      `select count(*) from public.contact_imports where organization_id = '${tenant.organizationId}';`,
    ),
  ).toBe(1)
  expect(
    localSql(
      `select string_agg(first_name || ' ' || coalesce(phone, '-') || ' ' || coalesce(source, '-'), ', ' order by first_name)
       from public.contacts
       where organization_id = '${tenant.organizationId}' and email in ('${mail('ana')}', '${mail('beto')}');`,
    ),
  ).toBe('Ana +525511110091 referral, Beto - -')

  // Bitácora: un renglón resumido.
  await page.goto(`/app/${tenant.organizationId}/configuracion/bitacora`)
  await expect(
    page
      .getByTestId('audit-entry')
      .filter({ hasText: 'Importó 2 contactos (2 omitidos por duplicado, 2 con errores)' }),
  ).toHaveCount(1)

  // Ver contactos: ya aparecen en la lista.
  await page.goto(`/app/${tenant.organizationId}/contactos`)
  await expect(page.getByRole('link', { name: 'Ana Importada' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Beto Importado' })).toBeVisible()
})

test('Excel (.xlsx): un archivo hecho en Excel se importa (teléfono guardado como número)', async ({
  page,
  tenant,
}) => {
  const buffer = await writeXlsxFile([
    [
      { value: 'Nombre', fontWeight: 'bold' },
      { value: 'Apellidos', fontWeight: 'bold' },
      { value: 'Celular', fontWeight: 'bold' },
      { value: 'E-mail', fontWeight: 'bold' },
      { value: '¿Cómo llegó?', fontWeight: 'bold' },
    ],
    ['Dora', 'Excel', 5511110093, mail('dora'), 'whatsapp'],
    ['Emilio', 'Excel', '+52 1 55 1111 0094', null, 'Visitó el negocio'],
  ]).toBuffer()

  await signIn(page, tenant.owner.email)
  await openImport(page, tenant.organizationId)
  await page.getByLabel('Archivo de Excel (.xlsx) o CSV').setInputFiles({
    name: 'clientes.xlsx',
    mimeType: XLSX_TYPE,
    buffer,
  })
  await expect(
    page.getByRole('heading', { level: 2, name: 'Relaciona las columnas' }),
  ).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Teléfono (opcional)' })).toContainText(
    'Columna C · Celular',
  )
  await page.getByRole('button', { name: 'Revisar filas' }).click()
  await expect(page.getByTestId('import-ready-value')).toHaveText('2')
  await page.getByRole('button', { name: 'Importar 2 contactos' }).click()
  await expect(page.getByTestId('import-imported-value')).toHaveText('2')
  await expect(page.getByRole('button', { name: 'Descargar filas con error' })).toHaveCount(0)

  expect(
    localSql(
      `select string_agg(first_name || ' ' || coalesce(phone, '-') || ' ' || coalesce(source, '-'), ', ' order by first_name)
       from public.contacts where organization_id = '${tenant.organizationId}' and last_name = 'Excel';`,
    ),
  ).toBe('Dora +525511110093 whatsapp, Emilio +525511110094 walk_in')

  await page.getByRole('link', { name: 'Ver contactos' }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Contactos', exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: 'Dora Excel' })).toBeVisible()
})

test('Excel grande (lectura en un Web Worker): sin violaciones de la CSP y límite del plan', async ({
  page,
  tenant,
}) => {
  // 600 filas con notas largas: la hoja pasa de 512 KB sin comprimir, así que read-excel-file (fflate) la
  // descomprime en un Web Worker `blob:` (CSP: worker-src 'self' blob:). 600 + 5 > 500 del plan Gratis.
  const note = 'Nota de prueba larga para que el archivo pese más. '.repeat(20)
  const buffer = await writeXlsxFile([
    ['Nombre', 'Notas'],
    ...Array.from({ length: 600 }, (_, index) => [
      `Persona ${index + 1} ${RUN}`,
      `${note}${index}`,
    ]),
  ]).toBuffer()

  await page.addInitScript({
    content: `
      globalThis.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        globalThis.__cspViolations.push(event.violatedDirective + ' ' + event.blockedURI);
      });
    `,
  })
  const response = await page.request.get('/app/x')
  expect(response.headers()['content-security-policy']).toContain("worker-src 'self' blob:")

  await signIn(page, tenant.admin.email)
  await openImport(page, tenant.organizationId)
  await page.getByLabel('Archivo de Excel (.xlsx) o CSV').setInputFiles({
    name: 'muchos.xlsx',
    mimeType: XLSX_TYPE,
    buffer,
  })
  await expect(page.getByTestId('import-file-summary')).toContainText('600 filas con datos', {
    timeout: 20_000,
  })
  expect(await page.evaluate<string[]>('globalThis.__cspViolations ?? []')).toEqual([])

  await page.getByRole('button', { name: 'Revisar filas' }).click()
  await expect(page.getByTestId('import-ready-value')).toHaveText('600')
  await expect(page.getByText('El archivo no cabe en tu plan')).toBeVisible()
  await expect(page.getByText('puedes importar 495 como máximo')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Importar 600 contactos' })).toBeDisabled()
  expect(
    count(
      `select count(*) from public.contacts where organization_id = '${tenant.organizationId}';`,
    ),
  ).toBe(5)
})

test('plantillas para descargar y archivo con más de 1,000 filas', async ({ page, tenant }) => {
  const csv = ['Nombre', ...Array.from({ length: 1001 }, (_, index) => `Persona ${index}`)].join(
    '\n',
  )
  await signIn(page, tenant.admin.email)
  await openImport(page, tenant.organizationId)

  // Plantillas: solo la fila de títulos (sin datos de ejemplo).
  const [csvTemplate] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Descargar plantilla CSV' }).click(),
  ])
  expect(csvTemplate.suggestedFilename()).toBe('plantilla-contactos-cierreflow.csv')
  expect(readFileSync(await csvTemplate.path(), 'utf8')).toBe(
    '\uFEFFNombre,Apellidos,Empresa,Correo,Teléfono,Origen,Notas\r\n',
  )
  const [xlsxTemplate] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Descargar plantilla de Excel' }).click(),
  ])
  expect(xlsxTemplate.suggestedFilename()).toBe('plantilla-contactos-cierreflow.xlsx')
  expect(await readSheet(await xlsxTemplate.path())).toEqual([
    ['Nombre', 'Apellidos', 'Empresa', 'Correo', 'Teléfono', 'Origen', 'Notas'],
  ])

  await page.getByLabel('Archivo de Excel (.xlsx) o CSV').setInputFiles({
    name: 'demasiados.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  })
  await expect(
    page.getByText(
      'El archivo tiene 1,001 filas con datos; el máximo es 1,000 por importación. Divídelo en partes.',
    ),
  ).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Sube tu archivo' })).toBeVisible()
})

test('un member no ve el botón ni puede abrir la pantalla', async ({ page, tenant }) => {
  await signIn(page, tenant.member.email)
  await page.goto(`/app/${tenant.organizationId}/contactos`)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Contactos', exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: 'Importar', exact: true })).toHaveCount(0)

  await page.goto(`/app/${tenant.organizationId}/contactos/importar`)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Solo para el propietario y los administradores' }),
  ).toBeVisible()
  await expect(page.getByLabel('Archivo de Excel (.xlsx) o CSV')).toHaveCount(0)
})

// ── Por partes (200 filas por llamada a import_contacts; src/features/contacts/import/batches.ts) ──

/** Sube el plan del negocio a uno de prueba con 2,000 contactos. Devuelve cómo dejarlo como estaba. */
function raisePlan(organizationId: string): () => void {
  const code = `e2e_big_${RUN}`
  const original = localSql(
    `select plan_id from public.organization_subscriptions where organization_id = '${organizationId}';`,
  )
  localSql(`
    insert into public.plans (code, name, max_members, max_contacts, max_active_leads, max_pipelines, is_active)
    values ('${code}', 'Plan de prueba (e2e)', 3, 2000, 200, 1, false);
    update public.organization_subscriptions set plan_id = (select id from public.plans where code = '${code}')
    where organization_id = '${organizationId}';
  `)
  return () => {
    localSql(`
      update public.organization_subscriptions set plan_id = '${original}' where organization_id = '${organizationId}';
      delete from public.plans where code = '${code}';
    `)
  }
}

/** Cuenta las llamadas a import_contacts que manda el navegador (revisión e importación). */
function countImportCalls(page: Page): () => number {
  let calls = 0
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/rest/v1/rpc/import_contacts')) {
      calls += 1
    }
  })
  return () => calls
}

test('1,000 filas con notas largas: se revisan e importan en 5 partes', async ({
  page,
  tenant,
}) => {
  test.setTimeout(180_000)
  const note = 'Nota larga de prueba para revisar la importación por partes. '.repeat(66).trim()
  expect(note.length).toBeGreaterThan(3900)
  const csv = [
    'Nombre,Correo,Notas',
    ...Array.from(
      { length: 1000 },
      (_, index) => `Mil ${index} ${RUN},${mail(`mil.${index}`)},${note}`,
    ),
  ].join('\r\n')
  // Debajo del límite de 5 MB del archivo.
  expect(Buffer.byteLength(csv, 'utf8')).toBeLessThan(5 * 1024 * 1024)

  const restorePlan = raisePlan(tenant.organizationId)
  try {
    const calls = countImportCalls(page)
    await signIn(page, tenant.admin.email)
    await openImport(page, tenant.organizationId)
    await page.getByLabel('Archivo de Excel (.xlsx) o CSV').setInputFiles({
      name: 'mil.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf8'),
    })
    await expect(page.getByTestId('import-file-summary')).toContainText('1,000 filas con datos', {
      timeout: 20_000,
    })

    await page.getByRole('button', { name: 'Revisar filas' }).click()
    await expect(
      page.getByRole('heading', { level: 2, name: 'Revisa antes de importar' }),
    ).toBeVisible({ timeout: 60_000 })
    await expect(page.getByTestId('import-ready-value')).toHaveText('1,000')
    await expect(page.getByTestId('import-plan')).toHaveText(
      'Tu plan permite hasta 2,000 contactos. Tienes 5 y este archivo agregaría 1,000.',
    )
    const reviewCalls = calls()
    expect(reviewCalls).toBe(5)

    await page.getByRole('button', { name: 'Importar 1,000 contactos' }).click()
    await expect(page.getByRole('heading', { level: 2, name: 'Resultado' })).toBeVisible({
      timeout: 90_000,
    })
    await expect(page.getByTestId('import-imported-value')).toHaveText('1,000')
    await expect(page.getByTestId('import-failed')).toHaveCount(0)
    await expect(page.getByText('Importamos 1,000 contactos.')).toBeVisible()
    expect(calls() - reviewCalls).toBe(5)

    const org = `organization_id = '${tenant.organizationId}'`
    expect(count(`select count(*) from public.contacts where ${org};`)).toBe(1005)
    expect(count(`select count(*) from public.contact_imports where ${org};`)).toBe(5)
    expect(
      count(
        `select count(*) from public.contacts where ${org} and char_length(notes) = ${note.length};`,
      ),
    ).toBe(1000)
  } finally {
    restorePlan()
  }
})

test('un lote falla: el resultado dice qué filas faltan y el reintento las importa una sola vez', async ({
  page,
  tenant,
}) => {
  test.setTimeout(120_000)
  const csv = [
    'Nombre,Correo',
    ...Array.from({ length: 450 }, (_, index) => `Lote ${index} ${RUN},${mail(`lote.${index}`)}`),
  ].join('\r\n')
  const org = `organization_id = '${tenant.organizationId}'`
  const lotEmails = `email like 'e2e.import.lote.%.${RUN}@example.com'`

  await signIn(page, tenant.admin.email)
  await openImport(page, tenant.organizationId)
  await page.getByLabel('Archivo de Excel (.xlsx) o CSV').setInputFiles({
    name: 'lotes.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  })
  await page.getByRole('button', { name: 'Revisar filas' }).click()
  await expect(page.getByTestId('import-ready-value')).toHaveText('450')

  // Desde aquí solo hay importaciones reales. La segunda parte (filas 202 a 401) se corta una vez, como si se
  // fuera la conexión.
  let realImports = 0
  await page.route('**/rest/v1/rpc/import_contacts', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    realImports += 1
    if (realImports === 2) return route.abort('internetdisconnected')
    return route.fallback()
  })
  await page.getByRole('button', { name: 'Importar 450 contactos' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Resultado' })).toBeVisible({
    timeout: 60_000,
  })
  const failed = page.getByTestId('import-failed')
  await expect(failed).toContainText(
    'No se importaron las filas 202 a 401: no pudimos conectar con el servidor.',
  )
  await expect(failed).toContainText('Las demás filas sí se procesaron.')
  await expect(page.getByTestId('import-imported-value')).toHaveText('250')
  expect(realImports).toBe(3)
  expect(count(`select count(*) from public.contacts where ${org} and ${lotEmails};`)).toBe(250)
  expect(count(`select count(*) from public.contact_imports where ${org};`)).toBe(2)

  // Las filas que faltan también están en la tabla y en la descarga, con el motivo.
  await expect(page.getByTestId('import-row').filter({ hasText: `Lote 200 ${RUN}` })).toContainText(
    'No se importó: no pudimos conectar con el servidor.',
  )
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Descargar filas con error' }).click(),
  ])
  const missing = readFileSync(await download.path(), 'utf8')
    .replace(/^\uFEFF/, '')
    .trim()
    .split('\r\n')
  expect(missing).toHaveLength(201)
  expect(missing[1]).toContain(`Lote 200 ${RUN},${mail('lote.200')},No se importó:`)
  await scanBoth(page, 'Importar contactos: resultado con filas que faltan')

  // Reintentar: solo se manda la parte que faltó, con el mismo identificador. Nada se duplica.
  await page.getByRole('button', { name: 'Reintentar las filas que faltan' }).click()
  await expect(page.getByText('Se importaron las filas que faltaban.')).toBeVisible({
    timeout: 30_000,
  })
  await expect(failed).toHaveCount(0)
  await expect(page.getByTestId('import-imported-value')).toHaveText('450')
  await expect(page.getByRole('heading', { level: 2, name: 'Resultado' })).toBeFocused()
  expect(realImports).toBe(4)
  expect(count(`select count(*) from public.contacts where ${org} and ${lotEmails};`)).toBe(450)
  expect(
    count(`select count(distinct email) from public.contacts where ${org} and ${lotEmails};`),
  ).toBe(450)
  expect(count(`select count(*) from public.contact_imports where ${org};`)).toBe(3)
})
