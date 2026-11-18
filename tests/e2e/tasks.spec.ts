import { expect, test, type Page } from '@playwright/test'

import { organizationIdFrom, signIn } from './support/helpers'
import { localSql } from './support/local-db'

// Sesión 6 — tareas y "Seguimientos pendientes". Datos con prefijo propio; se borran físicamente al terminar.
// Parte aleatoria: cada worker carga el archivo por separado y no deben compartir el prefijo.
const RUN = `E2E-T ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

test.afterAll(() => {
  localSql(`
    delete from public.tasks where title like '${RUN}%';
    delete from public.leads where title like '${RUN}%';`)
})

let counter = 0
const unique = (label: string) => `${RUN}-${(counter += 1)}-${Date.now().toString(36)} ${label}`
const sqlText = (value: string) => `'${value.replaceAll("'", "''")}'`

/**
 * Oportunidad de prueba (de José, de la seed) con el próximo seguimiento indicado (SQL). En "Negociación": las
 * pruebas de arrastre de leads.spec.ts usan Nuevo, Contactado y Ganado, y una tarjeta nueva en esas columnas
 * movería sus tarjetas a mitad del arrastre.
 */
function createLead(
  title: string,
  followUp: string,
  ownerEmail = 'member.a@example.com',
  createdAt = 'now()',
): string {
  return localSql(`
    insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, next_follow_up_at,
                              owner_id, created_by, created_at)
    select c.organization_id, c.id, p.id, s.id, ${sqlText(title)}, 5000, ${followUp},
           (select id from auth.users where email = ${sqlText(ownerEmail)}),
           (select id from auth.users where email = 'admin.a@example.com'), ${createdAt}
    from public.contacts c
    join public.pipelines p on p.organization_id = c.organization_id and p.is_default
    join public.pipeline_stages s on s.pipeline_id = p.id and s.name = 'Negociación'
    where c.email = 'jose.demo@example.com'
    returning id;`)
}

/** "2026-11-16T10:00": ayer a las 10:00, hora de CDMX (para el input datetime-local). */
function yesterdayAt10InMexicoCity(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(Date.now() - 24 * 3_600_000))
  return `${parts}T10:00`
}

/** La fila de una tarea en la lista con ese nombre (exacto: los títulos llevan sufijos únicos). */
function taskRow(page: Page, listName: string, title: string) {
  return page
    .getByRole('list', { name: listName, exact: true })
    .getByRole('listitem')
    .filter({ hasText: title })
}

test('crear una tarea desde una oportunidad → verla en Mis tareas → completarla → sale de pendientes', async ({
  page,
}) => {
  const leadTitle = unique('Oportunidad con tarea')
  const taskTitle = unique('Llamar para confirmar')
  // Seguimiento de la oportunidad en el futuro: lo único pendiente será la tarea.
  const leadId = createLead(leadTitle, `now() + interval '5 days'`)
  await signIn(page, 'member.a@example.com')
  const organizationId = organizationIdFrom(page)

  // Desde la ficha de la oportunidad, con vencimiento ayer (hora de CDMX).
  await page.goto(`/app/${organizationId}/oportunidades/${leadId}`)
  await page.getByRole('button', { name: 'Nueva tarea' }).click()
  const sheet = page.getByRole('dialog', { name: 'Nueva tarea' })
  await expect(sheet.getByText(`Para: Oportunidad: ${leadTitle}`)).toBeVisible()
  // Validación en línea: sin título no se guarda.
  await sheet.getByRole('button', { name: 'Crear tarea' }).click()
  await expect(sheet.getByText('Escribe qué hay que hacer.')).toBeVisible()
  await sheet.getByLabel('¿Qué hay que hacer?').fill(taskTitle)
  await sheet.getByLabel('Vence (opcional)').fill(yesterdayAt10InMexicoCity())
  await sheet.getByRole('combobox', { name: 'Prioridad' }).click()
  await page.getByRole('option', { name: 'Alta' }).click()
  // Quien la crea queda como responsable por defecto.
  await expect(sheet.getByRole('button', { name: /\(tú\)/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await sheet.getByRole('button', { name: 'Crear tarea' }).click()
  await expect(page.getByText(`Creamos la tarea "${taskTitle}".`)).toBeVisible()
  await expect(taskRow(page, 'Tareas', taskTitle)).toContainText('Vencida')

  // La base guardó la fecha en hora de CDMX (10:00 = 16:00 UTC) y la ligó a la oportunidad.
  expect(
    localSql(
      `select to_char(due_at at time zone 'America/Mexico_City', 'HH24:MI') || '|' || priority || '|' || (lead_id = ${sqlText(leadId)})
       from public.tasks where title = ${sqlText(taskTitle)};`,
    ),
  ).toBe('10:00|high|true')

  // Mis tareas (desde el menú).
  await page.getByRole('link', { name: 'Tareas', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Tareas' })).toBeVisible()
  const mine = taskRow(page, 'Mis tareas', taskTitle)
  await expect(mine).toContainText('Vencida')
  await expect(mine.getByRole('link', { name: new RegExp(leadTitle) })).toBeVisible()

  // También en Vencidas y en Seguimientos pendientes.
  await page.getByRole('link', { name: 'Vencidas' }).click()
  await expect(taskRow(page, 'Vencidas', taskTitle)).toBeVisible()
  await page.getByRole('link', { name: /^Seguimientos/ }).click()
  await expect(taskRow(page, 'Tareas vencidas', taskTitle)).toBeVisible()

  // Completarla desde Mis tareas.
  await page.getByRole('link', { name: 'Tareas', exact: true }).click()
  await page.getByRole('link', { name: 'Mis tareas' }).click()
  await taskRow(page, 'Mis tareas', taskTitle)
    .getByRole('button', { name: `Completar "${taskTitle}"` })
    .click()
  await expect(page.getByText(`Completaste "${taskTitle}".`)).toBeVisible()
  await expect(taskRow(page, 'Mis tareas', taskTitle)).toHaveCount(0)
  expect(
    localSql(
      `select t.status || '|' || (t.completed_by = u.id) from public.tasks t, auth.users u
       where t.title = ${sqlText(taskTitle)} and u.email = 'member.a@example.com';`,
    ),
  ).toBe('done|true')

  // Fuera de pendientes: ni en Vencidas ni en Seguimientos pendientes; sí en Completadas.
  await page.getByRole('link', { name: 'Vencidas' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Tareas' })).toBeVisible()
  await expect(page.getByText(taskTitle)).toHaveCount(0)
  await page.getByRole('link', { name: /^Seguimientos/ }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Seguimientos pendientes' }),
  ).toBeVisible()
  await expect(page.getByLabel('Cargando tareas vencidas')).toHaveCount(0)
  await expect(page.getByText(taskTitle)).toHaveCount(0)
  await page.getByRole('link', { name: 'Tareas', exact: true }).click()
  await page.getByRole('link', { name: 'Completadas' }).click()
  const done = taskRow(page, 'Completadas', taskTitle)
  await expect(done).toContainText('Completada el')

  // Y se puede reabrir.
  await done.getByRole('button', { name: `Reabrir "${taskTitle}"` }).click()
  await expect(page.getByText(`"${taskTitle}" vuelve a estar pendiente.`)).toBeVisible()
  await page.getByRole('link', { name: 'Mis tareas' }).click()
  await expect(taskRow(page, 'Mis tareas', taskTitle)).toBeVisible()
})

test('una oportunidad con seguimiento vencido aparece en Seguimientos pendientes (y sale al programarlo)', async ({
  page,
}) => {
  const overdue = unique('Seguimiento vencido')
  const withoutDate = unique('Sin fecha de seguimiento')
  const onTime = unique('Seguimiento al día')
  createLead(overdue, `now() - interval '2 days'`)
  createLead(withoutDate, 'null', 'admin.a@example.com')
  createLead(onTime, `now() + interval '2 days'`)

  await signIn(page, 'admin.a@example.com')

  // Contador en la barra lateral (tareas vencidas + oportunidades pendientes).
  const counter = page.getByTestId('follow-ups-count')
  await expect(counter).toHaveText(/^\d+\+?$/)
  await expect(page.getByRole('link', { name: /^Seguimientos \(\d+ pendientes?\)$/ })).toBeVisible()

  await page.getByRole('link', { name: /^Seguimientos/ }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Seguimientos pendientes' }),
  ).toBeVisible()
  const leads = page.getByRole('list', { name: 'Oportunidades pendientes' })
  const overdueRow = leads.getByRole('listitem').filter({ hasText: overdue })
  await expect(overdueRow).toContainText('Vencido')
  await expect(leads.getByRole('listitem').filter({ hasText: withoutDate })).toContainText(
    'Sin seguimiento',
  )
  await expect(leads.getByRole('listitem').filter({ hasText: onTime })).toHaveCount(0)

  // Filtro por responsable: la vencida es de member.a; la que no tiene fecha, de admin.a.
  await page.getByRole('combobox', { name: 'Responsable' }).click()
  await page.getByRole('option', { name: /\(tú\)/ }).click()
  await expect(leads.getByRole('listitem').filter({ hasText: withoutDate })).toBeVisible()
  await expect(leads.getByRole('listitem').filter({ hasText: overdue })).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Responsable' }).click()
  await page.getByRole('option', { name: 'Todo el equipo' }).click()

  // Programar el seguimiento la saca de pendientes.
  await leads
    .getByRole('listitem')
    .filter({ hasText: overdue })
    .getByRole('link', { name: 'Programar seguimiento' })
    .click()
  await page.getByLabel('Próximo seguimiento (opcional)').fill('2099-01-15T10:00')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByRole('heading', { level: 1, name: overdue })).toBeVisible()
  await page.getByRole('link', { name: /^Seguimientos/ }).click()
  await expect(leads.getByRole('listitem').filter({ hasText: withoutDate })).toBeVisible()
  await expect(leads.getByRole('listitem').filter({ hasText: overdue })).toHaveCount(0)
})

test('al entrar avisa de los seguimientos pendientes y lleva a la lista', async ({ page }) => {
  createLead(unique('Para el aviso'), `now() - interval '1 day'`)
  await signIn(page, 'owner.a@example.com')
  const toast = page.getByText(/^Tienes \d+ seguimientos? pendientes?$/).first()
  await expect(toast).toBeVisible()
  await page.getByRole('button', { name: 'Ver pendientes' }).first().click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Seguimientos pendientes' }),
  ).toBeVisible()
  // Una vez por pestaña: al volver al inicio no se repite el aviso (el Inicio lo muestra como recuadro).
  await page.getByRole('link', { name: 'Inicio' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Hola')
  await expect(page.getByRole('link', { name: 'Ver pendientes' })).toBeVisible()
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'seguimiento' })).toHaveCount(
    0,
  )
})

test('un member solo puede eliminar las tareas que creó; desde el contacto también se crean', async ({
  page,
}) => {
  const ofAdmin = unique('Creada por admin')
  const ofMember = unique('Creada por member')
  localSql(`
    insert into public.tasks (organization_id, title, contact_id, created_by)
    select c.organization_id, ${sqlText(ofAdmin)}, c.id, (select id from auth.users where email = 'admin.a@example.com')
    from public.contacts c where c.email = 'jose.demo@example.com';`)
  const contactId = localSql(
    `select id from public.contacts where email = 'jose.demo@example.com';`,
  )
  await signIn(page, 'member.a@example.com')
  const organizationId = organizationIdFrom(page)
  await page.goto(`/app/${organizationId}/contactos/${contactId}`)

  // Crear desde la ficha del contacto, con el teclado.
  await page.getByRole('button', { name: 'Nueva tarea' }).click()
  const sheet = page.getByRole('dialog', { name: 'Nueva tarea' })
  await expect(sheet.getByLabel('¿Qué hay que hacer?')).toBeFocused()
  await page.keyboard.type(ofMember)
  await page.keyboard.press('Enter')
  await expect(page.getByText(`Creamos la tarea "${ofMember}".`)).toBeVisible()

  const adminRow = taskRow(page, 'Tareas', ofAdmin)
  const memberRow = taskRow(page, 'Tareas', ofMember)
  await expect(adminRow).toBeVisible()
  await expect(adminRow.getByRole('button', { name: /^Eliminar/ })).toHaveCount(0)
  await expect(adminRow.getByRole('button', { name: /^Editar/ })).toBeVisible()

  await memberRow.getByRole('button', { name: `Eliminar "${ofMember}"` }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Eliminar' }).click()
  await expect(page.getByText(`Eliminamos la tarea "${ofMember}".`)).toBeVisible()
  await expect(memberRow).toHaveCount(0)
  expect(localSql(`select count(*) from public.tasks where title = ${sqlText(ofAdmin)};`)).toBe('1')
})

test('en el celular las tareas y los seguimientos no se desbordan', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, 'member.a@example.com')
  const organizationId = organizationIdFrom(page)
  for (const path of ['tareas', 'tareas?vista=vencidas', 'seguimientos']) {
    await page.goto(`/app/${organizationId}/${path}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0)
    const overflow = Number(
      await page.evaluate(
        'document.documentElement.scrollWidth - document.documentElement.clientWidth',
      ),
    )
    expect(overflow, `desborde horizontal en /${path}`).toBeLessThanOrEqual(0)
  }
})

test('una nota agregada aparece arriba en el historial con la fecha en formato es-MX', async ({
  page,
}) => {
  const leadTitle = unique('Historial con nota')
  const note = `Nota ${leadTitle}`
  // Creada hace una hora: la nota (ahora) debe quedar arriba de "Oportunidad creada".
  const leadId = createLead(
    leadTitle,
    `now() + interval '3 days'`,
    'member.a@example.com',
    `now() - interval '1 hour'`,
  )
  await signIn(page, 'member.a@example.com')
  const organizationId = organizationIdFrom(page)
  await page.goto(`/app/${organizationId}/oportunidades/${leadId}`)
  await page.getByLabel('Detalle', { exact: true }).fill(note)
  await page.getByRole('button', { name: 'Agregar al historial' }).click()
  await expect(page.getByText('Guardamos la nota.')).toBeVisible()

  const first = page
    .getByRole('list', { name: 'Registros del historial' })
    .getByRole('listitem')
    .first()
  await expect(first).toContainText(note)
  // "17 nov 2026, 8:37 p.m.": día, mes abreviado y año en español de México, hora de CDMX.
  const today = new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'medium',
    timeZone: 'America/Mexico_City',
  }).format(new Date())
  await expect(first.locator('time')).toContainText(today)
  await expect(first.locator('time')).toHaveText(
    /^\d{1,2} [a-z]{3} \d{4}, \d{1,2}:\d{2}\s?[ap]\.\s?m\.$/,
  )
})
