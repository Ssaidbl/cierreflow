import type { BrowserContext, Page } from '@playwright/test'

import { expectAccessible } from './support/axe'
import { expect, test } from './support/fixtures'
import { signIn } from './support/helpers'
import { localSql, type Tenant } from './support/local-db'

// "Enviar WhatsApp" con enlaces wa.me (diseño del piloto, §0 y §2). CierreFlow solo abre WhatsApp con el mensaje
// listo; la persona confirma si lo envió. Todas las pruebas usan su propio negocio (fixture `tenant`, copia de
// "Taller Demo A") y NADA llega a WhatsApp: wa.me se intercepta y responde una página vacía de prueba.

const sqlText = (value: string) => `'${value.replaceAll("'", "''")}'`
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function leadIdOf(tenant: Tenant, title: string): string {
  return localSql(
    `select id from public.leads where organization_id = '${tenant.organizationId}' and title = ${sqlText(title)};`,
  )
}

function contactIdOf(tenant: Tenant, email: string): string {
  return localSql(
    `select id from public.contacts where organization_id = '${tenant.organizationId}' and email = ${sqlText(email)};`,
  )
}

/**
 * La oportunidad de la refaccionaria (contacto sin teléfono) queda pendiente (sin próximo seguimiento) y se
 * agrega una tarea vencida de ese contacto: así aparecen en Seguimientos pendientes.
 */
function makePendingWithoutPhone(tenant: Tenant) {
  const org = tenant.organizationId
  localSql(`
    update public.leads set next_follow_up_at = null
    where organization_id = '${org}' and title = 'Convenio de refacciones (demo)';
    insert into public.tasks (organization_id, title, due_at, priority, contact_id, created_by)
    select '${org}', 'Mandar cotización a la refaccionaria (demo)', now() - interval '2 hours', 'normal',
           c.id, '${tenant.owner.id}'
    from public.contacts c
    where c.organization_id = '${org}' and c.email = 'compras.refaccionaria@example.com';`)
}

/** Nada sale hacia WhatsApp: cualquier https://wa.me/… responde "ok" sin red. */
async function blockWhatsApp(context: BrowserContext) {
  await context.route('https://wa.me/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }),
  )
}

/** Clic en "Abrir WhatsApp" (pestaña nueva) y cierra esa pestaña. */
async function openWhatsApp(page: Page) {
  const popup = page.waitForEvent('popup')
  await page
    .getByRole('dialog')
    .getByRole('link', { name: /^Abrir WhatsApp/ })
    .click()
  await (await popup).close()
}

async function chooseOption(page: Page, label: string, option: string) {
  await page.getByRole('dialog').getByLabel(label, { exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

/** Claves de mensajes de WhatsApp pendientes de confirmar en esta pestaña. */
function pendingKeys(page: Page): Promise<number> {
  return page.evaluate(() => {
    // Sin tipos del DOM en las pruebas: se accede a sessionStorage con un tipo mínimo.
    const { sessionStorage } = globalThis as unknown as {
      sessionStorage: { length: number; key: (index: number) => string | null }
    }
    let count = 0
    for (let index = 0; index < sessionStorage.length; index += 1) {
      if (sessionStorage.key(index)?.startsWith('cierreflow.whatsappPending.')) count += 1
    }
    return count
  })
}

test('desde la oportunidad: plantilla → enlace wa.me con el texto → "Sí, lo envié" → historial y seguimiento en 2 días', async ({
  page,
  context,
  tenant,
}) => {
  await blockWhatsApp(context)
  const org = tenant.organizationId
  const leadId = leadIdOf(tenant, 'Mantenimiento de flotilla (demo)')
  await signIn(page, tenant.owner.email)
  await page.goto(`/app/${org}/oportunidades/${leadId}`)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Mantenimiento de flotilla (demo)' }),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Enviar WhatsApp', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Enviar WhatsApp a Lucía' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('+52 55 1111 0001')
  await expect(dialog).toContainText(
    'Se abre WhatsApp con el mensaje listo; tú lo envías. CierreFlow no envía nada por ti.',
  )
  // Sin mensaje no se puede abrir WhatsApp.
  await expect(dialog.getByRole('button', { name: 'Abrir WhatsApp' })).toBeDisabled()

  await chooseOption(page, 'Plantilla', 'Seguimiento de cotización')
  const message = dialog.getByLabel('Mensaje', { exact: true })
  await expect(message).toHaveValue(/Lucía/)
  const text = await message.inputValue()
  expect(text).toContain('Mantenimiento de flotilla (demo)')
  expect(text).toContain('$45,000.00')
  expect(text).toContain(tenant.organizationName)
  // {responsable}: quien atiende la oportunidad.
  expect(text).toContain('Olga Demo (Owner A)')
  expect(text).not.toMatch(/\{(nombre|negocio|servicio|monto|responsable)\}/)
  await expect(dialog.getByTestId('whatsapp-missing-variables')).toHaveCount(0)
  await expectAccessible(page, 'Enviar WhatsApp (oportunidad)')

  const link = dialog.getByRole('link', { name: /^Abrir WhatsApp/ })
  const prefix = 'https://wa.me/525511110001?text='
  const href = (await link.getAttribute('href')) ?? ''
  expect(href.startsWith(prefix)).toBe(true)
  expect(decodeURIComponent(href.slice(prefix.length))).toBe(text)
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')

  await openWhatsApp(page)
  const confirm = page.getByRole('dialog', { name: '¿Enviaste el mensaje?' })
  await expect(confirm).toBeVisible()
  await expect(confirm).toContainText(text)
  // La pregunta se guarda por si WhatsApp cierra la pestaña.
  expect(await pendingKeys(page)).toBe(1)
  await expectAccessible(page, '¿Enviaste el mensaje?')

  await confirm.getByRole('button', { name: 'Sí, lo envié' }).click()
  await expect(page.getByText('Registramos el mensaje de WhatsApp.')).toBeVisible()
  const followUp = page.getByRole('dialog', { name: 'Próximo seguimiento' })
  await expect(followUp).toContainText('próximo seguimiento de la oportunidad')
  await followUp.getByRole('button', { name: 'En 2 días' }).click()
  await expect(page.getByText(/^Programamos el próximo seguimiento para /)).toBeVisible()
  await expect(followUp).toBeHidden()
  expect(await pendingKeys(page)).toBe(0)

  // Historial de la oportunidad: registrado por la persona, sin afirmar que se envió.
  const entry = page
    .getByRole('list', { name: 'Registros del historial' })
    .getByRole('listitem')
    .filter({ hasText: 'Mensaje de WhatsApp' })
  await expect(entry).toContainText(text)
  await expect(entry).toContainText(
    'Registrado por Olga Demo (Owner A). CierreFlow no puede confirmar que se envió.',
  )

  expect(
    localSql(`
      select type || '|' || (metadata ->> 'via') || '|' || (metadata ->> 'template_name') || '|' ||
             (body = ${sqlText(text)}) || '|' || (contact_id is null)
      from public.activities
      where organization_id = '${org}' and lead_id = '${leadId}' and type = 'whatsapp';`),
  ).toBe('whatsapp|wa_link|Seguimiento de cotización|true|true')
  // Pasado mañana a las 10:00, hora de la Ciudad de México (zona del negocio).
  expect(
    localSql(`
      select (next_follow_up_at at time zone 'America/Mexico_City')
             = ((now() at time zone 'America/Mexico_City')::date + 2 + time '10:00')
      from public.leads where id = '${leadId}';`),
  ).toBe('t')

  // El tipo de un mensaje de WhatsApp no se puede cambiar al editarlo.
  await entry.getByRole('button', { name: 'Editar' }).click()
  await expect(entry.getByLabel('Tipo', { exact: true })).toBeDisabled()
  await entry.getByRole('button', { name: 'Cancelar' }).click()

  // Inicio → Actividad reciente.
  await page.goto(`/app/${org}`)
  await expect(
    page.getByTestId('dashboard-activity-item').filter({ hasText: 'Mensaje de WhatsApp' }),
  ).toHaveCount(1)
})

test('al recargar antes de responder la pregunta vuelve; "No, no lo envié" no registra nada (390 px)', async ({
  page,
  context,
  tenant,
}) => {
  await blockWhatsApp(context)
  await page.setViewportSize({ width: 390, height: 844 })
  const org = tenant.organizationId
  const contactId = contactIdOf(tenant, 'jose.demo@example.com')
  await signIn(page, tenant.member.email)
  await page.goto(`/app/${org}/contactos/${contactId}`)
  await expect(page.getByRole('heading', { level: 1, name: 'José Demo Martínez' })).toBeVisible()

  await page.getByRole('button', { name: 'Enviar WhatsApp', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Enviar WhatsApp a José' })
  await expect(dialog).toBeVisible()
  // De entrada, su oportunidad activa más reciente.
  await expect(dialog.getByLabel('¿Sobre qué oportunidad?', { exact: true })).toContainText(
    'Afinación mayor (demo)',
  )

  // Sin oportunidad, la plantilla de cotización no tiene servicio ni monto: se avisa y no se abre WhatsApp.
  await chooseOption(page, '¿Sobre qué oportunidad?', 'Ninguna')
  await chooseOption(page, 'Plantilla', 'Seguimiento de cotización')
  const message = dialog.getByLabel('Mensaje', { exact: true })
  await expect(message).toHaveValue(/\{servicio\}/)
  await expect(
    dialog.getByText(
      'Este mensaje usa {servicio} y {monto}, pero no hay un dato para llenarlos. Escríbelos o bórralos.',
    ),
  ).toBeVisible()
  await expect(dialog.getByRole('link', { name: /^Abrir WhatsApp/ })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Abrir WhatsApp' })).toBeDisabled()
  await expectAccessible(page, 'Enviar WhatsApp (contacto, 390 px)')

  // Escribirlo a mano quita el aviso y habilita el enlace (acentos, emoji y salto de línea).
  const text = 'Hola José, ¿te late si te llamo mañana?\nSaludos 👍'
  await message.fill(text)
  await expect(dialog.getByTestId('whatsapp-missing-variables')).toHaveCount(0)
  await expect(dialog.getByRole('link', { name: /^Abrir WhatsApp/ })).toHaveAttribute(
    'href',
    `https://wa.me/525511110002?text=${encodeURIComponent(text)}`,
  )
  await openWhatsApp(page)
  await expect(page.getByRole('dialog', { name: '¿Enviaste el mensaje?' })).toBeVisible()

  // En el celular WhatsApp puede cerrar o recargar la pestaña: al volver, la pregunta sigue ahí.
  await page.reload()
  const prompt = page.getByRole('dialog', { name: '¿Enviaste el mensaje?' })
  await expect(prompt).toBeVisible()
  await expect(prompt).toContainText('José')
  await expect(prompt).toContainText('¿te late si te llamo mañana?')
  await expectAccessible(page, '¿Enviaste el mensaje? (al recargar, 390 px)')

  await prompt.getByRole('button', { name: 'No, no lo envié' }).click()
  await expect(page.getByText('No registramos nada.')).toBeVisible()
  await expect(prompt).toBeHidden()
  // Apareció sola (nada tenía el foco): al cerrarse, el foco va al título de la pantalla y no a <body>.
  await expect(page.getByRole('heading', { level: 1, name: 'José Demo Martínez' })).toBeFocused()
  expect(await pendingKeys(page)).toBe(0)
  expect(
    localSql(
      `select count(*) from public.activities where organization_id = '${org}' and type = 'whatsapp';`,
    ),
  ).toBe('0')

  // Ya respondida, no se vuelve a preguntar.
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'José Demo Martínez' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('a un contacto sin oportunidades activas: se registra en su historial y el seguimiento es una tarea', async ({
  page,
  context,
  tenant,
}) => {
  await blockWhatsApp(context)
  const org = tenant.organizationId
  const ernesto = contactIdOf(tenant, 'ernesto.demo@example.com')
  await signIn(page, tenant.admin.email)
  await page.goto(`/app/${org}/contactos/${ernesto}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Ernesto Demo López' })).toBeVisible()

  await page.getByRole('button', { name: 'Enviar WhatsApp', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Enviar WhatsApp a Ernesto' })
  await expect(dialog).toBeVisible()
  // Su única oportunidad está perdida: no hay nada que elegir.
  await expect(dialog.getByLabel('¿Sobre qué oportunidad?', { exact: true })).toHaveCount(0)
  await chooseOption(page, 'Plantilla', 'Agradecimiento')
  await expect(dialog.getByLabel('Mensaje', { exact: true })).toHaveValue(
    new RegExp(
      `^Hola Ernesto, gracias por tu confianza en ${escapeRegExp(tenant.organizationName)}\\.`,
    ),
  )
  await expect(dialog.getByRole('link', { name: /^Abrir WhatsApp/ })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/14155550100\?text=Hola%20Ernesto/,
  )
  await openWhatsApp(page)
  await page
    .getByRole('dialog', { name: '¿Enviaste el mensaje?' })
    .getByRole('button', { name: 'Sí, lo envié' })
    .click()
  const followUp = page.getByRole('dialog', { name: 'Próximo seguimiento' })
  await expect(followUp).toContainText('Te creamos una tarea')
  await followUp.getByRole('button', { name: 'Mañana' }).click()
  await expect(page.getByText(/^Programamos el próximo seguimiento para /)).toBeVisible()
  await expect(followUp).toBeHidden()

  await expect(
    page
      .getByRole('list', { name: 'Registros del historial' })
      .getByRole('listitem')
      .filter({ hasText: 'Mensaje de WhatsApp' }),
  ).toContainText('Registrado por Adán Demo (Admin A). CierreFlow no puede confirmar que se envió.')
  await expect(page.getByText('Dar seguimiento por WhatsApp a Ernesto')).toBeVisible()

  expect(
    localSql(`
      select (contact_id = '${ernesto}') || '|' || (lead_id is null) || '|' || (metadata ->> 'via') || '|' ||
             (metadata ->> 'template_name')
      from public.activities where organization_id = '${org}' and type = 'whatsapp';`),
  ).toBe('true|true|wa_link|Agradecimiento')
  // Mañana a las 10:00 (hora del negocio), asignada a quien envió el mensaje.
  expect(
    localSql(`
      select (t.contact_id = '${ernesto}') || '|' ||
             ((t.due_at at time zone 'America/Mexico_City')
               = ((now() at time zone 'America/Mexico_City')::date + 1 + time '10:00')) || '|' ||
             (select string_agg(a.user_id::text, ',') from public.task_assignments a where a.task_id = t.id)
      from public.tasks t
      where t.organization_id = '${org}' and t.title = 'Dar seguimiento por WhatsApp a Ernesto';`),
  ).toBe(`true|true|${tenant.admin.id}`)
})

test('botón en el tablero y en Seguimientos pendientes; sin teléfono, el enlace para agregarlo', async ({
  page,
  context,
  tenant,
}) => {
  await blockWhatsApp(context)
  const org = tenant.organizationId
  const refaccionaria = contactIdOf(tenant, 'compras.refaccionaria@example.com')
  const editRefaccionaria = `/app/${org}/contactos/${refaccionaria}/editar`
  const addRefaccionariaPhone = 'Agregar el teléfono de Refaccionaria Demo para WhatsApp'
  // La oportunidad de la refaccionaria (sin teléfono) queda pendiente y tiene una tarea vencida.
  makePendingWithoutPhone(tenant)
  await signIn(page, tenant.admin.email)

  // Contacto sin teléfono: en lugar del botón, el enlace para agregarlo.
  await page.goto(`/app/${org}/contactos/${refaccionaria}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Refaccionaria Demo' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Agregar teléfono para WhatsApp' })).toHaveAttribute(
    'href',
    `/app/${org}/contactos/${refaccionaria}/editar`,
  )
  await expect(page.getByRole('button', { name: 'Enviar WhatsApp', exact: true })).toHaveCount(0)

  // Tablero: el botón solo en las tarjetas cuyo contacto tiene teléfono; en las demás, el enlace para
  // agregarlo. Ninguno arrastra ni "toma" la tarjeta.
  await page.goto(`/app/${org}/oportunidades`)
  await expect(page.getByRole('region', { name: 'Tablero de oportunidades' })).toBeVisible()
  const card = (title: string) => page.locator('li[data-lead-id]').filter({ hasText: title })
  const moveHandle = (title: string) =>
    page.getByRole('button', { name: new RegExp(`^Mover "${escapeRegExp(title)}"`) })
  await expect(
    card('Convenio de refacciones (demo)').getByRole('button', { name: /^Enviar WhatsApp/ }),
  ).toHaveCount(0)
  const boardAddPhone = card('Convenio de refacciones (demo)').getByRole('link', {
    name: addRefaccionariaPhone,
  })
  await expect(boardAddPhone).toHaveAttribute('href', editRefaccionaria)
  await expect(boardAddPhone).toHaveAttribute('draggable', 'false')
  // Con el teclado: el aviso dice qué hace y Espacio no toma la tarjeta.
  await boardAddPhone.focus()
  await expect(page.getByRole('tooltip')).toHaveText('Agregar teléfono para WhatsApp')
  await page.keyboard.press('Space')
  await expect(moveHandle('Convenio de refacciones (demo)')).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await expect(
    card('Mantenimiento de flotilla (demo)').getByRole('link', { name: /^Agregar el teléfono/ }),
  ).toHaveCount(0)
  const boardButton = card('Mantenimiento de flotilla (demo)').getByRole('button', {
    name: 'Enviar WhatsApp a Lucía Demo Hernández',
  })
  await expect(boardButton).toHaveAttribute('draggable', 'false')
  await boardButton.click()
  const fromBoard = page.getByRole('dialog', { name: 'Enviar WhatsApp a Lucía' })
  await expect(fromBoard).toContainText('Mantenimiento de flotilla (demo)')
  await page.keyboard.press('Escape')
  await expect(fromBoard).toBeHidden()
  // El foco vuelve al botón que abrió el panel.
  await expect(boardButton).toBeFocused()
  await expect(moveHandle('Mantenimiento de flotilla (demo)')).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  // Cerrar sin abrir WhatsApp no deja ninguna pregunta pendiente.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await pendingKeys(page)).toBe(0)

  // Seguimientos pendientes: la oportunidad vencida y la tarea vencida de Lucía; la tarea sin contacto, no.
  await page.goto(`/app/${org}/seguimientos`)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Seguimientos pendientes' }),
  ).toBeVisible()
  const pendingLeads = page.getByRole('list', { name: 'Oportunidades pendientes' })
  await expect(
    pendingLeads
      .getByRole('listitem')
      .filter({ hasText: 'Mantenimiento de flotilla (demo)' })
      .getByRole('button', { name: 'Enviar WhatsApp a Lucía Demo Hernández' }),
  ).toBeVisible()
  // Sin teléfono: el enlace para agregarlo, con texto visible.
  const rowAddPhone = pendingLeads
    .getByRole('listitem')
    .filter({ hasText: 'Convenio de refacciones (demo)' })
    .getByRole('link', { name: addRefaccionariaPhone })
  await expect(rowAddPhone).toHaveText('Agregar el teléfono')
  await expect(rowAddPhone).toHaveAttribute('href', editRefaccionaria)
  const overdue = page.getByRole('list', { name: 'Tareas vencidas' }).getByRole('listitem')
  const noContact = overdue.filter({ hasText: 'Llamar a cliente demo para confirmar cita' })
  await expect(noContact.getByRole('button', { name: /^Enviar WhatsApp/ })).toHaveCount(0)
  await expect(noContact.getByRole('link', { name: /^Agregar el teléfono/ })).toHaveCount(0)
  await expect(
    overdue
      .filter({ hasText: 'Mandar cotización a la refaccionaria (demo)' })
      .getByRole('link', { name: addRefaccionariaPhone }),
  ).toHaveAttribute('href', editRefaccionaria)
  const taskButton = overdue
    .filter({ hasText: 'Llamar para dar seguimiento a la cotización (demo)' })
    .getByRole('button', { name: 'Enviar WhatsApp a Lucía Demo Hernández' })
  await taskButton.click()
  const fromTask = page.getByRole('dialog', { name: 'Enviar WhatsApp a Lucía' })
  // La tarea es de una oportunidad: el mensaje es sobre ella.
  await expect(fromTask).toContainText('Mantenimiento de flotilla (demo)')
  await page.keyboard.press('Escape')
  await expect(fromTask).toBeHidden()
  await expect(taskButton).toBeFocused()

  // Agregar el teléfono desde el tablero: al volver (sin recargar la página), la tarjeta ya tiene el botón.
  const sidebar = page.locator('[data-slot="sidebar"]')
  await sidebar.getByRole('link', { name: 'Oportunidades', exact: true }).click()
  await card('Convenio de refacciones (demo)')
    .getByRole('link', { name: addRefaccionariaPhone })
    .click()
  await expect(page).toHaveURL(new RegExp(`${editRefaccionaria}$`))
  await page.getByLabel('Teléfono (opcional)').fill('55 1111 0009')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByText('Guardamos los cambios.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Refaccionaria Demo' })).toBeVisible()
  await sidebar.getByRole('link', { name: 'Oportunidades', exact: true }).click()
  await expect(
    card('Convenio de refacciones (demo)').getByRole('button', {
      name: 'Enviar WhatsApp a Refaccionaria Demo',
    }),
  ).toBeVisible()
  await expect(
    card('Convenio de refacciones (demo)').getByRole('link', { name: addRefaccionariaPhone }),
  ).toHaveCount(0)
  await sidebar.getByRole('link', { name: /^Seguimientos/ }).click()
  await expect(
    page
      .getByRole('list', { name: 'Oportunidades pendientes' })
      .getByRole('listitem')
      .filter({ hasText: 'Convenio de refacciones (demo)' })
      .getByRole('button', { name: 'Enviar WhatsApp a Refaccionaria Demo' }),
  ).toBeVisible()
})

test('tableta con el menú abierto (768 y 1024 px): fichas y Seguimientos sin desbordes', async ({
  page,
  tenant,
}) => {
  const org = tenant.organizationId
  makePendingWithoutPhone(tenant)
  const overflow = () =>
    page.evaluate<number>(
      'document.documentElement.scrollWidth - document.documentElement.clientWidth',
    )
  const screens = [
    {
      path: `contactos/${contactIdOf(tenant, 'lucia.demo@example.com')}`,
      title: 'Lucía Demo Hernández',
      label: 'contacto con teléfono',
    },
    {
      path: `contactos/${contactIdOf(tenant, 'compras.refaccionaria@example.com')}`,
      title: 'Refaccionaria Demo',
      label: 'contacto sin teléfono',
    },
    {
      path: `oportunidades/${leadIdOf(tenant, 'Mantenimiento de flotilla (demo)')}`,
      title: 'Mantenimiento de flotilla (demo)',
      label: 'oportunidad',
    },
    { path: 'seguimientos', title: 'Seguimientos pendientes', label: 'Seguimientos pendientes' },
  ]
  await signIn(page, tenant.owner.email)

  for (const [width, height] of [
    [768, 1024],
    [1024, 768],
  ] as const) {
    await page.setViewportSize({ width, height })
    for (const screen of screens) {
      const where = `${screen.label} a ${width} px`
      await page.goto(`/app/${org}/${screen.path}`)
      const heading = page.getByRole('heading', { level: 1, name: screen.title })
      await expect(heading).toBeVisible()
      // El menú lateral está abierto (no es el panel del celular).
      await expect(page.locator('[data-slot="sidebar"][data-state="expanded"]')).toBeVisible()
      await expect.poll(overflow, { message: `Sin scroll horizontal: ${where}` }).toBe(0)
      const box = await heading.boundingBox()
      expect(box?.width ?? 0, `Ancho del título: ${where}`).toBeGreaterThanOrEqual(200)
    }

    // Seguimientos: en cada fila el texto conserva su ancho y los botones no se salen de la tarjeta.
    const rows = page.locator('li[data-lead-id]')
    await expect(rows).not.toHaveCount(0)
    for (const row of await rows.all()) {
      const rowBox = await row.boundingBox()
      const textBox = await row.locator(':scope > div').first().boundingBox()
      expect(textBox?.width ?? 0, `Texto de la fila a ${width} px`).toBeGreaterThanOrEqual(200)
      for (const action of await row.locator(':scope > div').last().locator('a, button').all()) {
        const actionBox = await action.boundingBox()
        expect(
          (actionBox?.x ?? 0) + (actionBox?.width ?? 0),
          `Botón dentro de la fila a ${width} px`,
        ).toBeLessThanOrEqual((rowBox?.x ?? 0) + (rowBox?.width ?? 0) + 0.5)
      }
    }
    const tasks = page.getByRole('list', { name: 'Tareas vencidas' }).locator('li[data-task-id]')
    for (const task of await tasks.all()) {
      const titleBox = await task.locator('p').first().boundingBox()
      expect(titleBox?.width ?? 0, `Título de la tarea a ${width} px`).toBeGreaterThanOrEqual(150)
    }
  }
})
