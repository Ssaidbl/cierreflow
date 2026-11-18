import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { organizationIdFrom, searchInHistory, signIn } from './support/helpers'
import { localSql } from './support/local-db'

// Sesión 5 — oportunidades y Kanban. Datos con prefijo propio; se borran físicamente al terminar (solo local).
// Parte aleatoria: cada worker de Playwright carga el archivo por separado y, si dos lo cargan en el mismo
// milisegundo, el afterAll de uno borraba los datos que el otro todavía estaba usando (falla intermitente).
const RUN = `E2E ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

// Todas las pruebas usan el tablero de la Org A: en paralelo, una tarjeta nueva de otra prueba mueve las demás
// justo mientras se arrastra. En orden (sin saltarse las siguientes si una falla).
test.describe.configure({ mode: 'default' })

test.afterAll(() => {
  localSql(`delete from public.leads where title like '${RUN}%';`)
})

let counter = 0
/** Título único por prueba (también al repetirlas con --repeat-each). */
const unique = (label: string) => `${RUN}-${(counter += 1)}-${Date.now().toString(36)} ${label}`

const sqlText = (value: string) => `'${value.replaceAll("'", "''")}'`

/** Oportunidad de prueba creada directo en la base (de José, de la seed) en la etapa indicada. */
function createLead(title: string, stageName = 'Nuevo'): string {
  return localSql(`
    insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, created_by)
    select c.organization_id, c.id, p.id, s.id, ${sqlText(title)}, 5000,
           (select id from auth.users where email = 'admin.a@example.com')
    from public.contacts c
    join public.pipelines p on p.organization_id = c.organization_id and p.is_default
    join public.pipeline_stages s on s.pipeline_id = p.id and s.name = ${sqlText(stageName)}
    where c.email = 'jose.demo@example.com'
    returning id;`)
}

function leadInDb(title: string): string {
  return localSql(
    `select status || '|' || (closed_at is not null) || '|' || coalesce(lost_reason, '') from public.leads where title = ${sqlText(title)};`,
  )
}

function localEnv(name: string): string {
  const line = readFileSync('.env.local', 'utf8')
    .split('\n')
    .find((item) => item.startsWith(`${name}=`))
  if (!line) throw new Error(`Falta ${name} en .env.local (pnpm env:local)`)
  return line.slice(name.length + 1).trim()
}

/** PATCH directo a la API REST con la sesión real de la página (para saltarse la interfaz). */
async function patchAsCurrentUser(page: Page, table: string, id: string, body: object) {
  return page.evaluate(
    async ({ url, key, path, payload }) => {
      const storageKey = Object.keys(localStorage).find((item) => /^sb-.+-auth-token$/.test(item))
      const session = JSON.parse(localStorage.getItem(storageKey ?? '') ?? '{}') as {
        access_token?: string
      }
      const result = await fetch(`${url}/rest/v1/${path}`, {
        method: 'PATCH',
        headers: {
          apikey: key,
          Authorization: `Bearer ${session.access_token ?? ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      })
      return { status: result.status, body: await result.text() }
    },
    {
      url: localEnv('VITE_SUPABASE_URL'),
      key: localEnv('VITE_SUPABASE_PUBLISHABLE_KEY'),
      path: `${table}?id=eq.${id}`,
      payload: body,
    },
  )
}

const column = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const card = (page: Page, title: string) =>
  page.locator('li[data-lead-id]').filter({ hasText: title })
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const moveHandle = (page: Page, title: string) =>
  page.getByRole('button', { name: new RegExp(`^Mover "${escapeRegExp(title)}"`) })

/** Mouse: presionar sobre la tarjeta, arrastrarla en pasos (como una persona) y soltarla en la columna. */
async function dragWithMouse(page: Page, title: string, columnName: string) {
  const target = column(page, columnName)
  await target.scrollIntoViewIfNeeded()
  // hover espera a que la tarjeta esté visible y quieta antes de medirla.
  await card(page, title).hover()
  const from = await card(page, title).boundingBox()
  const to = await target.boundingBox()
  if (!from || !to) throw new Error('No se ve la tarjeta o la columna')
  await page.mouse.move(from.x + from.width / 2, from.y + from.height - 12)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 16, from.y + from.height - 4, { steps: 4 })
  await page.mouse.move(to.x + to.width / 2, to.y + Math.min(to.height / 2, 240), { steps: 12 })
  await page.mouse.up()
}

async function openBoard(page: Page) {
  await page.getByRole('link', { name: 'Oportunidades', exact: true }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Oportunidades' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Tablero de oportunidades' })).toBeVisible()
}

/** Teclado: tomar la tarjeta con Espacio, moverla `steps` etapas a la derecha y soltarla con Espacio. */
async function moveWithKeyboard(page: Page, title: string, steps: number) {
  const handle = moveHandle(page, title)
  await handle.focus()
  await page.keyboard.press('Space')
  await expect(handle).toHaveAttribute('aria-pressed', 'true')
  for (let index = 0; index < steps; index += 1) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
}

test('crear una oportunidad → moverla con el mouse y con el teclado → recargar y sigue ahí', async ({
  page,
}) => {
  const title = unique('Afinación mayor')
  await signIn(page, 'admin.a@example.com')
  await openBoard(page)

  // Crear.
  await page.getByRole('link', { name: 'Nueva oportunidad' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Nueva oportunidad' })).toBeVisible()
  await page.getByLabel('Contacto', { exact: true }).fill('jose demo')
  await page.getByRole('button', { name: 'Elegir a José Demo Martínez' }).click()
  await expect(page.getByRole('button', { name: 'Cambiar contacto' })).toBeVisible()
  await page.getByLabel('Servicio de interés').fill(title)
  await page.getByLabel('Valor estimado sin IVA (MXN) (opcional)').fill('12500')
  await page.getByRole('button', { name: 'Guardar oportunidad' }).click()
  await expect(page.getByText(`Guardamos la oportunidad "${title}".`)).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  // Monto en formato es-MX, MXN.
  await expect(page.getByText('$12,500.00').first()).toBeVisible()

  await openBoard(page)
  await expect(card(page, title)).toBeVisible()
  await expect(
    column(page, 'Nuevo').locator('li[data-lead-id]').filter({ hasText: title }),
  ).toBeVisible()
  await expect(card(page, title)).toContainText('$12,500.00')

  // Mouse: arrastrar de "Nuevo" a "Contactado".
  await dragWithMouse(page, title, 'Contactado')
  await expect(page.getByText(`Movimos "${title}" a Contactado.`)).toBeVisible()
  await expect(
    column(page, 'Contactado').locator('li[data-lead-id]').filter({ hasText: title }),
  ).toBeVisible()

  // Teclado: de "Contactado" a "Ganado" (Cotización enviada → Negociación → Ganado).
  await moveWithKeyboard(page, title, 3)
  await expect(page.getByText(`Movimos "${title}" a Ganado.`)).toBeVisible()
  await expect(
    column(page, 'Ganado').locator('li[data-lead-id]').filter({ hasText: title }),
  ).toBeVisible()
  // El foco sigue a la tarjeta en su nueva columna.
  await expect(moveHandle(page, title)).toBeFocused()

  // Recargar: persiste.
  await page.reload()
  await expect(
    column(page, 'Ganado').locator('li[data-lead-id]').filter({ hasText: title }),
  ).toBeVisible()
  expect(leadInDb(title)).toBe('won|true|')

  // El historial de la ficha tiene los dos cambios de etapa.
  await card(page, title).getByRole('link', { name: title }).click()
  const history = page.getByRole('list', { name: 'Registros del historial' })
  await expect(history.getByText('Cambio de etapa')).toHaveCount(2)
  await expect(history).toContainText('De Contactado a Ganado')
  await expect(history).toContainText('De Nuevo a Contactado')
})

test('de "Nuevo" a "Ganado": con el mouse y con el teclado se registra el cierre', async ({
  page,
}) => {
  const byMouse = unique('Mouse a Ganado')
  const byKeyboard = unique('Teclado a Ganado')
  createLead(byMouse)
  createLead(byKeyboard)
  // Ancho suficiente para ver las 6 columnas y soltar con el mouse en "Ganado".
  await page.setViewportSize({ width: 2200, height: 1000 })
  await signIn(page, 'admin.a@example.com')
  await openBoard(page)

  await dragWithMouse(page, byMouse, 'Ganado')
  await expect(
    column(page, 'Ganado').locator('li[data-lead-id]').filter({ hasText: byMouse }),
  ).toBeVisible()

  // Con el teclado en una pantalla normal: el tablero se desplaza solo hasta la columna elegida.
  await page.setViewportSize({ width: 1280, height: 720 })
  await moveWithKeyboard(page, byKeyboard, 4)
  await expect(
    column(page, 'Ganado').locator('li[data-lead-id]').filter({ hasText: byKeyboard }),
  ).toBeVisible()
  await expect(column(page, 'Ganado')).toBeInViewport()

  await page.reload()
  await expect(
    column(page, 'Ganado').locator('li[data-lead-id]').filter({ hasText: byMouse }),
  ).toBeVisible()
  await expect(
    column(page, 'Ganado').locator('li[data-lead-id]').filter({ hasText: byKeyboard }),
  ).toBeVisible()
  expect(leadInDb(byMouse)).toBe('won|true|')
  expect(leadInDb(byKeyboard)).toBe('won|true|')
})

test('Escape cancela; si la base rechaza el cambio, la tarjeta regresa y se avisa; perder pide el motivo', async ({
  page,
}) => {
  const title = unique('Reversión')
  createLead(title)
  await signIn(page, 'admin.a@example.com')
  await openBoard(page)

  // Escape cancela sin mover.
  const handle = moveHandle(page, title)
  await handle.focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  await expect(handle).toHaveAttribute('aria-pressed', 'false')
  await expect(
    column(page, 'Nuevo').locator('li[data-lead-id]').filter({ hasText: title }),
  ).toBeVisible()

  // La API falla: la tarjeta se mueve de inmediato (optimista) y regresa con un aviso.
  let release: () => void = () => undefined
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/rest/v1/leads?*', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    await held
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'PGRST000', message: 'Servicio no disponible (prueba)' }),
    })
  })
  await moveWithKeyboard(page, title, 1)
  await expect(
    column(page, 'Contactado').locator('li[data-lead-id]').filter({ hasText: title }),
  ).toBeVisible()
  release()
  await expect(page.getByText(`No pudimos mover "${title}".`, { exact: false })).toBeVisible()
  await expect(
    column(page, 'Nuevo').locator('li[data-lead-id]').filter({ hasText: title }),
  ).toBeVisible()
  expect(leadInDb(title)).toBe('open|false|')
  await page.unroute('**/rest/v1/leads?*')

  // Perder: pide el motivo (opcional) y lo guarda.
  await moveWithKeyboard(page, title, 5)
  const dialog = page.getByRole('alertdialog')
  await expect(dialog.getByRole('heading', { name: `¿Mover "${title}" a Perdido?` })).toBeVisible()
  await dialog.getByLabel('Motivo (opcional)').fill('Eligió otro taller (prueba)')
  await dialog.getByRole('button', { name: 'Marcar como perdida' }).click()
  await expect(
    column(page, 'Perdido').locator('li[data-lead-id]').filter({ hasText: title }),
  ).toBeVisible()
  await expect.poll(() => leadInDb(title)).toBe('lost|true|Eligió otro taller (prueba)')
})

test('en el celular se cambia la etapa con "Mover a…" y la página no se desborda', async ({
  page,
}) => {
  const title = unique('Celular')
  createLead(title)
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, 'admin.a@example.com')
  await page.goto(`/app/${organizationIdFrom(page)}/oportunidades`)
  await expect(card(page, title)).toBeVisible()
  // Sin arrastrar: no hay botón de mover ni tarjeta arrastrable.
  await expect(moveHandle(page, title)).toHaveCount(0)
  await expect(card(page, title)).toHaveAttribute('draggable', 'false')

  await card(page, title).getByText('Mover a…').isVisible()
  await page.getByRole('combobox', { name: `Mover "${title}" a otra etapa` }).click()
  await page.getByRole('option', { name: 'Cotización enviada' }).click()
  await expect(page.getByText(`Movimos "${title}" a Cotización enviada.`)).toBeVisible()
  await expect(
    column(page, 'Cotización enviada').locator('li[data-lead-id]').filter({ hasText: title }),
  ).toBeAttached()

  const overflow = Number(
    await page.evaluate(
      'document.documentElement.scrollWidth - document.documentElement.clientWidth',
    ),
  )
  expect(overflow).toBeLessThanOrEqual(0)

  await page.reload()
  await expect(
    column(page, 'Cotización enviada').locator('li[data-lead-id]').filter({ hasText: title }),
  ).toBeAttached()
  expect(leadInDb(title)).toBe('open|false|')
})

test('un member no puede borrar oportunidades: ni en la interfaz ni directo contra la API', async ({
  page,
}) => {
  const title = unique('Del member')
  const leadId = createLead(title)
  await signIn(page, 'member.a@example.com')
  const organizationId = organizationIdFrom(page)
  await openBoard(page)
  await expect(page.getByRole('link', { name: 'Papelera' })).toHaveCount(0)

  await card(page, title).getByRole('link', { name: title }).click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Editar', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Eliminar', exact: true })).toHaveCount(0)

  const response = await patchAsCurrentUser(page, 'leads', leadId, {
    deleted_at: new Date().toISOString(),
  })
  expect(response.status).toBe(403)
  expect(response.body).toContain('42501')
  expect(localSql(`select deleted_at is null from public.leads where id = '${leadId}';`)).toBe('t')

  await page.goto(`/app/${organizationId}/oportunidades/papelera`)
  await expect(
    page.getByRole('heading', {
      name: 'Solo el propietario y los administradores ven la papelera',
    }),
  ).toBeVisible()
})

test('un contacto con oportunidades activas no se puede eliminar y se explica por qué', async ({
  page,
}) => {
  // Lucía (seed) tiene "Mantenimiento de flotilla (demo)" abierta.
  const contactId = localSql(
    `select id from public.contacts where email = 'lucia.demo@example.com';`,
  )
  await signIn(page, 'admin.a@example.com')
  await page.goto(`/app/${organizationIdFrom(page)}/contactos/${contactId}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Lucía Demo Hernández' })).toBeVisible()
  await expect(
    page.getByRole('list', { name: 'Oportunidades del contacto' }).getByRole('link', {
      name: 'Mantenimiento de flotilla (demo)',
    }),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Eliminar', exact: true }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(
    dialog.getByRole('heading', { name: 'No se puede eliminar a Lucía Demo Hernández' }),
  ).toBeVisible()
  await expect(dialog).toContainText('Este contacto tiene 1 oportunidad abierta.')
  await expect(dialog.getByRole('button', { name: 'Eliminar contacto' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Entendido' }).click()

  // La base lo impide aunque se salte la interfaz, y el error explica por qué.
  const response = await patchAsCurrentUser(page, 'contacts', contactId, {
    deleted_at: new Date().toISOString(),
  })
  expect(response.status).toBe(400)
  expect(response.body).toContain('P0001')
  expect(response.body).toContain(
    'Este contacto tiene 1 oportunidad abierta. Ciérrala (como ganada o perdida) o elimínala antes de eliminar el contacto.',
  )
  expect(
    localSql(`select deleted_at is null from public.contacts where id = '${contactId}';`),
  ).toBe('t')
})

test('la lista filtra por etapa, responsable y seguimiento vencido, y busca por contacto', async ({
  page,
}) => {
  await signIn(page, 'member.a@example.com')
  await openBoard(page)
  await page.getByRole('link', { name: 'Lista' }).click()
  await expect(page).toHaveURL(/\/oportunidades\/lista$/)

  // Búsqueda por el contacto, sin acentos.
  await page.getByRole('searchbox', { name: 'Buscar', exact: true }).fill('lucia demo')
  await expect.poll(() => searchInHistory(page)).toBe('lucia demo')
  expect(new URL(page.url()).searchParams.has('q')).toBe(false)
  await expect(page.getByRole('link', { name: 'Mantenimiento de flotilla (demo)' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Convenio de refacciones (demo)' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Limpiar filtros' }).first().click()

  // Seguimiento vencido: la de Lucía (vencida hace 2 días), no la de José (sin fecha).
  await page.getByRole('combobox', { name: 'Seguimiento' }).click()
  await page.getByRole('option', { name: 'Seguimiento vencido' }).click()
  await expect(page.getByRole('link', { name: 'Mantenimiento de flotilla (demo)' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Afinación mayor (demo)' })).toHaveCount(0)
  await expect(page.getByText('Vencido').first()).toBeVisible()

  // Etapa.
  await page.getByRole('combobox', { name: 'Seguimiento' }).click()
  await page.getByRole('option', { name: 'Todos' }).click()
  await page.getByRole('combobox', { name: 'Etapa' }).click()
  await page.getByRole('option', { name: 'Negociación' }).click()
  await expect(page.getByRole('link', { name: 'Convenio de refacciones (demo)' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Mantenimiento de flotilla (demo)' })).toHaveCount(0)

  // Responsable.
  await page.getByRole('button', { name: 'Limpiar filtros' }).first().click()
  await page.getByRole('combobox', { name: 'Responsable' }).click()
  await page.getByRole('option', { name: 'Mara Demo (Member A)' }).click()
  await expect(page.getByRole('link', { name: 'Afinación mayor (demo)' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Convenio de refacciones (demo)' })).toHaveCount(0)
})

test('la ficha del contacto muestra su historial y el de sus oportunidades, con la oportunidad de origen', async ({
  page,
}) => {
  const title = unique('Historial combinado')
  const note = `Nota en la oportunidad ${title}`
  const leadId = createLead(title)
  const contactId = localSql(
    `select id from public.contacts where email = 'jose.demo@example.com';`,
  )
  await signIn(page, 'member.a@example.com')
  const organizationId = organizationIdFrom(page)

  // Nota y cambio de etapa desde la ficha de la oportunidad.
  await page.goto(`/app/${organizationId}/oportunidades/${leadId}`)
  await page.getByLabel('Detalle').fill(note)
  await page.getByRole('button', { name: 'Agregar al historial' }).click()
  await expect(page.getByText('Guardamos la nota.')).toBeVisible()
  await page.getByRole('combobox', { name: 'Etapa' }).click()
  await page.getByRole('option', { name: 'Contactado' }).click()
  await expect(page.getByText(`Movimos "${title}" a Contactado.`)).toBeVisible()

  // En la ficha del contacto aparecen las dos, indicando de qué oportunidad vienen.
  await page.goto(`/app/${organizationId}/contactos/${contactId}`)
  const history = page.getByRole('list', { name: 'Registros del historial' })
  const noteItem = history.getByRole('listitem').filter({ hasText: note })
  await expect(noteItem).toBeVisible()
  await expect(noteItem.getByRole('link', { name: title })).toBeVisible()
  const stageItem = history
    .getByRole('listitem')
    .filter({ hasText: 'Cambio de etapa' })
    .filter({ has: page.getByRole('link', { name: title }) })
  await expect(stageItem).toContainText('De Nuevo a Contactado')
  await noteItem.getByRole('link', { name: title }).click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
})
