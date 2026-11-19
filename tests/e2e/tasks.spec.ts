import type { Page } from '@playwright/test'

import { expect, test } from './support/fixtures'
import { organizationIdFrom, signIn } from './support/helpers'
import { localSql, type Tenant } from './support/local-db'

// Sesión 6 — tareas y "Seguimientos pendientes". Las pruebas que escriben usan su propio negocio (fixture
// `tenant`, una copia de "Taller Demo A" que se borra al terminar); las de solo lectura usan la seed.
const RUN = `E2E-T ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

let counter = 0
const unique = (label: string) => `${RUN}-${(counter += 1)}-${Date.now().toString(36)} ${label}`
const sqlText = (value: string) => `'${value.replaceAll("'", "''")}'`

/**
 * Oportunidad de prueba (de José, en el negocio de la prueba) en "Negociación", con el próximo seguimiento
 * indicado (SQL) y el responsable indicado.
 */
function createLead(
  tenant: Tenant,
  title: string,
  followUp: string,
  owner: 'member' | 'admin' = 'member',
  createdAt = 'now()',
): string {
  return localSql(`
    insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, next_follow_up_at,
                              owner_id, created_by, created_at)
    select c.organization_id, c.id, p.id, s.id, ${sqlText(title)}, 5000, ${followUp},
           '${tenant[owner].id}', '${tenant.admin.id}', ${createdAt}
    from public.contacts c
    join public.pipelines p on p.organization_id = c.organization_id and p.is_default
    join public.pipeline_stages s on s.pipeline_id = p.id and s.name = 'Negociación'
    where c.organization_id = '${tenant.organizationId}' and c.email = 'jose.demo@example.com'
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
  tenant,
}) => {
  const leadTitle = unique('Oportunidad con tarea')
  const taskTitle = unique('Llamar para confirmar')
  // Seguimiento de la oportunidad en el futuro: lo único pendiente será la tarea.
  const leadId = createLead(tenant, leadTitle, `now() + interval '5 days'`)
  await signIn(page, tenant.member.email)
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
      `select t.status || '|' || (t.completed_by = '${tenant.member.id}') from public.tasks t
       where t.title = ${sqlText(taskTitle)};`,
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
  tenant,
}) => {
  const overdue = unique('Seguimiento vencido')
  const withoutDate = unique('Sin fecha de seguimiento')
  const onTime = unique('Seguimiento al día')
  createLead(tenant, overdue, `now() - interval '2 days'`)
  createLead(tenant, withoutDate, 'null', 'admin')
  createLead(tenant, onTime, `now() + interval '2 days'`)

  await signIn(page, tenant.admin.email)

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

test('aviso de pendientes: nunca en el Inicio; en otra pantalla, una vez (flotante en escritorio, dentro de la página en el celular)', async ({
  page,
  context,
  tenant,
}) => {
  createLead(tenant, unique('Para el aviso'), `now() - interval '1 day'`)
  const floating = (target: Page) =>
    target
      .locator('[data-sonner-toast]')
      .filter({ hasText: /Tienes \d+ seguimientos? pendientes?/ })

  // Al iniciar sesión se llega al Inicio: ahí está el recuadro y no sale el aviso flotante. Cuenta como
  // avisado: al pasar a otra pantalla en la misma pestaña tampoco sale.
  await signIn(page, tenant.owner.email)
  const organizationId = organizationIdFrom(page)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Hola')
  await expect(page.getByRole('link', { name: 'Ver pendientes' })).toBeVisible()
  await page.getByRole('link', { name: 'Contactos', exact: true }).first().click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Contactos', exact: true }),
  ).toBeVisible()
  await expect(page.getByTestId('follow-ups-count')).toBeVisible()
  await expect(floating(page)).toHaveCount(0)

  // Otra pestaña (su propio sessionStorage), en escritorio, entrando directo a Contactos: aviso flotante.
  const desktop = await context.newPage()
  await desktop.goto(`/app/${organizationId}/contactos`)
  await expect(floating(desktop)).toBeVisible()
  await expect(desktop.getByTestId('follow-ups-inline-notice')).toHaveCount(0)
  await floating(desktop).getByRole('button', { name: 'Ver pendientes' }).click()
  await expect(
    desktop.getByRole('heading', { level: 1, name: 'Seguimientos pendientes' }),
  ).toBeVisible()
  // Una vez por pestaña: al volver a otra pantalla no se repite.
  await desktop.getByRole('link', { name: 'Tareas', exact: true }).click()
  await expect(desktop.getByRole('heading', { level: 1, name: 'Tareas' })).toBeVisible()
  await expect(floating(desktop)).toHaveCount(0)

  // Celular: el aviso va dentro de la página, arriba del título (lo empuja, no lo tapa), y se puede cerrar.
  const mobile = await context.newPage()
  await mobile.setViewportSize({ width: 390, height: 844 })
  await mobile.goto(`/app/${organizationId}/contactos`)
  const notice = mobile.getByTestId('follow-ups-inline-notice')
  await expect(notice).toBeVisible()
  await expect(notice).toContainText(/Tienes \d+ seguimientos? pendientes?/)
  await expect(floating(mobile)).toHaveCount(0)
  await expect(notice).not.toHaveCSS('position', 'fixed')
  await expect(notice).not.toHaveCSS('position', 'absolute')
  const noticeBox = await notice.boundingBox()
  const titleBox = await mobile.getByRole('heading', { level: 1, name: 'Contactos' }).boundingBox()
  expect(noticeBox && titleBox && noticeBox.y + noticeBox.height <= titleBox.y).toBe(true)
  await notice.getByRole('button', { name: 'Cerrar aviso' }).click()
  await expect(notice).toHaveCount(0)
})

test('un member solo puede eliminar las tareas que creó; desde el contacto también se crean', async ({
  page,
  tenant,
}) => {
  const ofAdmin = unique('Creada por admin')
  const ofMember = unique('Creada por member')
  localSql(`
    insert into public.tasks (organization_id, title, contact_id, created_by)
    select c.organization_id, ${sqlText(ofAdmin)}, c.id, '${tenant.admin.id}'
    from public.contacts c
    where c.organization_id = '${tenant.organizationId}' and c.email = 'jose.demo@example.com';`)
  const contactId = localSql(
    `select id from public.contacts where organization_id = '${tenant.organizationId}' and email = 'jose.demo@example.com';`,
  )
  await signIn(page, tenant.member.email)
  const organizationId = organizationIdFrom(page)
  await page.goto(`/app/${organizationId}/contactos/${contactId}`)

  // Crear desde la ficha del contacto, con el teclado.
  await page.getByRole('button', { name: 'Nueva tarea' }).click()
  const sheet = page.getByRole('dialog', { name: 'Nueva tarea' })
  await expect(sheet.getByLabel('¿Qué hay que hacer?')).toBeFocused()
  await page.keyboard.type(ofMember)
  await page.keyboard.press('Enter')
  await expect(page.getByText(`Creamos la tarea "${ofMember}".`)).toBeVisible()
  // Al cerrarse el panel, el foco vuelve al botón que lo abrió.
  await expect(sheet).toBeHidden()
  await expect(page.getByRole('button', { name: 'Nueva tarea' })).toBeFocused()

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

test('al cerrar el panel de tareas, el foco vuelve al botón que lo abrió (crear, editar y desde Seguimientos)', async ({
  page,
  tenant,
}) => {
  const taskTitle = unique('Confirmar refacciones')
  const edited = `${taskTitle} (editada)`
  const leadTitle = unique('Sin seguimiento al día')
  const fromFollowUps = unique('Llamar para dar seguimiento')
  createLead(tenant, leadTitle, `now() - interval '2 days'`)
  await signIn(page, tenant.member.email)
  const organizationId = organizationIdFrom(page)

  // Tareas → "Nueva tarea": al cerrar con Escape, el foco vuelve al botón (no al inicio de la página).
  await page.goto(`/app/${organizationId}/tareas`)
  await expect(page.getByRole('heading', { level: 1, name: 'Tareas' })).toBeVisible()
  const newTask = page.getByRole('button', { name: 'Nueva tarea' })
  await newTask.click()
  const sheet = page.getByRole('dialog', { name: 'Nueva tarea' })
  await expect(sheet.getByLabel('¿Qué hay que hacer?')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(newTask).toBeFocused()

  // Solo con el teclado: abrirlo (Enter), crear la tarea (Enter) y el foco sigue en "Nueva tarea".
  await page.keyboard.press('Enter')
  await expect(sheet.getByLabel('¿Qué hay que hacer?')).toBeFocused()
  await page.keyboard.type(taskTitle)
  await page.keyboard.press('Enter')
  await expect(page.getByText(`Creamos la tarea "${taskTitle}".`)).toBeVisible()
  await expect(sheet).toBeHidden()
  await expect(newTask).toBeFocused()

  // Editar y guardar: el foco vuelve al botón Editar de esa tarea.
  await taskRow(page, 'Mis tareas', taskTitle)
    .getByRole('button', { name: `Editar "${taskTitle}"` })
    .click()
  const editSheet = page.getByRole('dialog', { name: 'Editar tarea' })
  await editSheet.getByLabel('¿Qué hay que hacer?').fill(edited)
  await editSheet.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByText(`Guardamos los cambios de "${edited}".`)).toBeVisible()
  await expect(editSheet).toBeHidden()
  await expect(
    taskRow(page, 'Mis tareas', edited).getByRole('button', { name: `Editar "${edited}"` }),
  ).toBeFocused()

  // Seguimientos pendientes → "Crear tarea" de una oportunidad: con Escape y después de crearla, el foco vuelve a
  // ese botón.
  await page.getByRole('link', { name: /^Seguimientos/ }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Seguimientos pendientes' }),
  ).toBeVisible()
  const createFromLead = page
    .getByRole('list', { name: 'Oportunidades pendientes' })
    .getByRole('listitem')
    .filter({ hasText: leadTitle })
    .getByRole('button', { name: 'Crear tarea' })
  await createFromLead.click()
  const leadSheet = page.getByRole('dialog', { name: 'Nueva tarea' })
  await expect(leadSheet.getByText(`Para: Oportunidad: ${leadTitle}`)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(leadSheet).toBeHidden()
  await expect(createFromLead).toBeFocused()

  await createFromLead.click()
  await leadSheet.getByLabel('¿Qué hay que hacer?').fill(fromFollowUps)
  await leadSheet.getByRole('button', { name: 'Crear tarea' }).click()
  await expect(page.getByText(`Creamos la tarea "${fromFollowUps}".`)).toBeVisible()
  await expect(leadSheet).toBeHidden()
  await expect(createFromLead).toBeFocused()
  expect(
    localSql(
      `select count(*) from public.tasks t join public.leads l on l.id = t.lead_id
       where t.title = ${sqlText(fromFollowUps)} and l.title = ${sqlText(leadTitle)};`,
    ),
  ).toBe('1')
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
  tenant,
}) => {
  const leadTitle = unique('Historial con nota')
  const note = `Nota ${leadTitle}`
  // Creada hace una hora: la nota (ahora) debe quedar arriba de "Oportunidad creada".
  const leadId = createLead(
    tenant,
    leadTitle,
    `now() + interval '3 days'`,
    'member',
    `now() - interval '1 hour'`,
  )
  await signIn(page, tenant.member.email)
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
