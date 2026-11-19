import type { Page } from '@playwright/test'

import { expectAccessible } from './support/axe'
import { expect, test } from './support/fixtures'
import { ORG_ID_IN_URL, signIn, uniqueEmail } from './support/helpers'
import { createConfirmedUser, deleteUser, localSql } from './support/local-db'

// Plantillas por giro (docs/PLANTILLAS-GIRO.md): "Crea tu negocio" con el giro, Configuración → Negocio (Giro) y
// Configuración → Embudo ("Aplicar plantilla de mi giro", con la vista previa calculada en la interfaz y
// aplicada por apply_sector_template).

const PASSWORD = 'Prueba1234'
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const RUN = `${Date.now()}${Math.floor(Math.random() * 1e6)}`
const createdUsers: string[] = []

test.afterAll(() => {
  for (const id of createdUsers) deleteUser(id)
})

const stageNames = (page: Page) => page.getByTestId('pipeline-stage-name')
const templateCard = (page: Page) => page.getByTestId('sector-template-card')
const openApplyDialog = (page: Page) =>
  templateCard(page).getByRole('button', { name: 'Aplicar plantilla de mi giro' }).click()

/** Abre "Crea tu negocio" con una cuenta nueva sin negocios. */
async function signInWithoutBusiness(page: Page, prefix: string) {
  const email = uniqueEmail(prefix)
  createdUsers.push(createConfirmedUser(email, PASSWORD, 'Dueña Giro E2E'))
  await signIn(page, email, PASSWORD)
  await expect(page).toHaveURL(/\/app\/nuevo$/)
  await expect(page.getByRole('heading', { name: 'Crea tu negocio' })).toBeVisible()
}

test('negocio nuevo de un giro: sus etapas y mensajes; cambiar el giro y aplicar su plantilla', async ({
  page,
}) => {
  await signInWithoutBusiness(page, 'giro')
  await page.getByLabel('Nombre del negocio').fill(`Taller Giro E2E ${RUN}`)
  const giro = page.getByRole('combobox', { name: 'Giro del negocio' })
  await expect(giro).toHaveText('Servicios en general')
  await giro.click()
  await page.getByRole('option', { name: 'Taller automotriz' }).click()
  await expect(giro).toHaveText('Taller automotriz')
  await expect(page.getByTestId('sector-stages-preview')).toHaveText(
    'Etapas: Nuevo → Diagnóstico → Cotización enviada → Autorizado → En reparación → Ganado / Perdido',
  )
  await page.getByRole('button', { name: 'Crear mi negocio' }).click()
  await page.waitForURL(ORG_ID_IN_URL)
  const org = ORG_ID_IN_URL.exec(new URL(page.url()).pathname)?.[1] ?? ''

  // La base guardó el giro y precargó sus 5 mensajes.
  expect(localSql(`select sector from public.organizations where id = '${org}';`)).toBe(
    'auto_repair',
  )
  expect(
    localSql(`select count(*) from public.message_templates where organization_id = '${org}';`),
  ).toBe('5')

  // Configuración → Embudo: las etapas del taller.
  await page.goto(`/app/${org}/configuracion/embudo`)
  const autoRepair = [
    'Nuevo',
    'Diagnóstico',
    'Cotización enviada',
    'Autorizado',
    'En reparación',
    'Ganado',
    'Perdido',
  ]
  await expect(stageNames(page)).toHaveText(autoRepair)
  await expect(templateCard(page)).toContainText('Tu giro: Taller automotriz.')
  await expect(
    templateCard(page)
      .getByRole('list', { name: 'Etapas de la plantilla de Taller automotriz' })
      .getByRole('listitem'),
  ).toHaveText(autoRepair)

  // Recién creado ya tiene todo: no hay nada que aplicar.
  await openApplyDialog(page)
  let dialog = page.getByRole('alertdialog', {
    name: 'Ya tienes la plantilla de Taller automotriz',
  })
  await expect(dialog).toContainText('Tu embudo ya tiene las etapas de tu giro.')
  await expect(dialog.getByRole('button', { name: 'Aplicar plantilla', exact: true })).toHaveCount(
    0,
  )
  await dialog.getByRole('button', { name: 'Cerrar' }).click()
  await expect(dialog).toBeHidden()

  // Configuración → Negocio: cambiar el giro a Barbería.
  await page.goto(`/app/${org}/configuracion/negocio`)
  const giroSetting = page.getByRole('combobox', { name: 'Giro', exact: true })
  await expect(giroSetting).toHaveText('Taller automotriz')
  await expect(
    page.getByText(
      'Cambiar el giro no cambia tu embudo. Para usar las etapas y los mensajes de tu giro, ve a Configuración → Embudo y aplica la plantilla.',
    ),
  ).toBeVisible()
  await giroSetting.click()
  await page.getByRole('option', { name: 'Barbería' }).click()
  await expect(giroSetting).toHaveText('Barbería')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByText('Guardamos los datos del negocio.')).toBeVisible()
  expect(localSql(`select sector from public.organizations where id = '${org}';`)).toBe(
    'barbershop',
  )

  // La bitácora lo cuenta con la palabra "giro" (sin valores: datos del negocio).
  await page.goto(`/app/${org}/configuracion/bitacora?tipo=negocio`)
  await expect(
    page.getByTestId('audit-entry').filter({ hasText: 'Actualizó los datos del negocio: giro' }),
  ).toBeVisible()

  // El embudo sigue igual hasta aplicar la plantilla.
  await page.goto(`/app/${org}/configuracion/embudo`)
  await expect(stageNames(page)).toHaveText(autoRepair)
  await expect(templateCard(page)).toContainText('Tu giro: Barbería.')
  await expect(
    templateCard(page)
      .getByRole('list', { name: 'Etapas de la plantilla de Barbería' })
      .getByRole('listitem'),
  ).toHaveText(['Nuevo', 'Cita agendada', 'Cita confirmada', 'Ganado', 'Perdido'])

  // Vista previa.
  await openApplyDialog(page)
  dialog = page.getByRole('alertdialog', { name: '¿Aplicar la plantilla de Barbería?' })
  await expect(dialog).toContainText(
    'Así queda tu embudo: Nuevo → Cita agendada → Cita confirmada → Ganado / Perdido.',
  )
  await expect(dialog.getByRole('list', { name: 'Se agregan' }).getByRole('listitem')).toHaveText([
    'Cita agendada',
    'Cita confirmada',
  ])
  await expect(dialog.getByRole('list', { name: 'Se quitan' }).getByRole('listitem')).toHaveText([
    'Diagnóstico',
    'Cotización enviada',
    'Autorizado',
    'En reparación',
  ])
  await expect(dialog.getByRole('list', { name: 'Se conservan' }).getByRole('listitem')).toHaveText(
    ['Nuevo'],
  )
  // Los mensajes de la barbería se agregan junto a los del taller; si el nombre ya existe, con el giro.
  const barbershopMessages = [
    'Primer contacto (Barbería)',
    'Seguimiento de cotización (Barbería)',
    'Recordatorio de cita',
    'Reactivar cliente (Barbería)',
    'Agradecimiento (Barbería)',
  ]
  await expect(dialog.getByTestId('sector-template-messages')).toContainText(
    'También agregamos 5 mensajes de WhatsApp de tu giro, junto a los que ya tienes; si ya tienes uno con el mismo nombre, el nuevo lleva el giro entre paréntesis.',
  )
  await expect(
    dialog.getByRole('list', { name: 'Mensajes de WhatsApp nuevos' }).getByRole('listitem'),
  ).toHaveText(barbershopMessages)
  await expectAccessible(page, 'Diálogo "Aplicar plantilla de mi giro"')

  // Aplicar.
  await dialog.getByRole('button', { name: 'Aplicar plantilla', exact: true }).click()
  await expect(
    page.getByText(
      'Aplicamos la plantilla de Barbería: 2 etapas nuevas, 4 quitadas, 5 mensajes nuevos.',
    ),
  ).toBeVisible()
  const barbershop = ['Nuevo', 'Cita agendada', 'Cita confirmada', 'Ganado', 'Perdido']
  await expect(stageNames(page)).toHaveText(barbershop)
  await page.reload()
  await expect(stageNames(page)).toHaveText(barbershop)
  // Los del taller no se borraron ni se cambiaron: ahora hay 10, cada uno con su giro.
  expect(
    localSql(
      `select string_agg(source_sector || ':' || template_key || ':' || name, ' | ' order by source_sector, sort_order)
       from public.message_templates where organization_id = '${org}';`,
    ),
  ).toBe(
    [
      'auto_repair:first_contact:Primer contacto',
      'auto_repair:quote_follow_up:Seguimiento de cotización',
      'auto_repair:appointment_reminder:Recordatorio de servicio',
      'auto_repair:reactivation:Reactivar cliente',
      'auto_repair:thanks:Agradecimiento',
      'barbershop:first_contact:Primer contacto (Barbería)',
      'barbershop:quote_follow_up:Seguimiento de cotización (Barbería)',
      'barbershop:appointment_reminder:Recordatorio de cita',
      'barbershop:reactivation:Reactivar cliente (Barbería)',
      'barbershop:thanks:Agradecimiento (Barbería)',
    ].join(' | '),
  )

  // Ya aplicada: no queda nada que aplicar, tampoco mensajes.
  await openApplyDialog(page)
  dialog = page.getByRole('alertdialog', { name: 'Ya tienes la plantilla de Barbería' })
  await expect(dialog.getByTestId('sector-template-messages')).toHaveText(
    'No hay nada que aplicar: tampoco hay mensajes de WhatsApp de tu giro que agregar.',
  )
  await dialog.getByRole('button', { name: 'Cerrar' }).click()
  await expect(dialog).toBeHidden()

  // Configuración → Mensajes: los de la barbería, junto a los del taller.
  await page.goto(`/app/${org}/configuracion/mensajes`)
  const messageNames = page.getByTestId('message-template-name')
  await expect(messageNames).toHaveCount(10)
  for (const name of [...barbershopMessages, 'Primer contacto', 'Recordatorio de servicio']) {
    await expect(
      messageNames.filter({ hasText: new RegExp(`^${escapeRegExp(name)}$`) }),
    ).toHaveCount(1)
  }
  await expect(page.getByTestId('message-templates-count')).toHaveText(
    '10 plantillas de 50 posibles.',
  )
})

test('Ganado se llama como una etapa del giro: no se puede aplicar, se explica y se renombra ahí mismo', async ({
  page,
  tenant,
}) => {
  const org = tenant.organizationId
  // Barbería tiene "Cita agendada"; la etapa de ventas ganadas del negocio de prueba se llama igual.
  localSql(`
    update public.organizations set sector = 'barbershop' where id = '${org}';
    update public.pipeline_stages set name = 'Cita agendada'
    where organization_id = '${org}' and stage_type = 'won';`)

  await signIn(page, tenant.owner.email)
  await page.goto(`/app/${org}/configuracion/embudo`)
  await expect(stageNames(page)).toHaveText([
    'Nuevo',
    'Contactado',
    'Cotización enviada',
    'Negociación',
    'Cita agendada',
    'Perdido',
  ])
  await openApplyDialog(page)
  const dialog = page.getByRole('alertdialog', {
    name: 'Todavía no se puede aplicar la plantilla de Barbería',
  })
  const clash = dialog.getByTestId('sector-template-closed-clash')
  await expect(clash).toContainText(
    'Tu etapa de ventas ganadas se llama "Cita agendada", igual que una etapa de tu giro.',
  )
  await expect(clash).toContainText(
    'Cámbiale el nombre en la lista de Etapas, arriba en esta página, y vuelve a intentarlo.',
  )
  await expect(
    dialog.getByRole('button', { name: 'Aplicar plantilla', exact: true }),
  ).toBeDisabled()
  await expectAccessible(
    page,
    'Diálogo de la plantilla: Ganado con el nombre de una etapa del giro',
  )

  // "Cambiar el nombre" cierra el diálogo y abre el editor de esa etapa, con el foco en el campo.
  await clash.getByRole('button', { name: 'Cambiar el nombre de "Cita agendada"' }).click()
  await expect(dialog).toBeHidden()
  const rename = page.getByLabel('Nuevo nombre para Cita agendada')
  await expect(rename).toBeFocused()
  await rename.fill('Ganado')
  await rename.press('Enter')
  await expect(page.getByText('La etapa ahora se llama "Ganado".')).toBeVisible()

  // Ya no choca (sigue bloqueada solo por las etapas con oportunidades del negocio de prueba).
  await openApplyDialog(page)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByTestId('sector-template-closed-clash')).toHaveCount(0)
  await expect(dialog.getByTestId('sector-template-blocked')).toBeVisible()
})

test('una etapa que se quitaría tiene oportunidades: no se puede aplicar y se explica cuáles', async ({
  page,
  tenant,
}) => {
  const org = tenant.organizationId
  // El negocio de prueba tiene el embudo de "Servicios en general" con oportunidades en Contactado,
  // Cotización enviada y Negociación; Barbería no tiene esas etapas.
  localSql(`update public.organizations set sector = 'barbershop' where id = '${org}';`)
  const stageId = (name: string) =>
    localSql(
      `select id from public.pipeline_stages where organization_id = '${org}' and name = '${name}';`,
    )

  await signIn(page, tenant.owner.email)
  await page.goto(`/app/${org}/configuracion/embudo`)
  const before = ['Nuevo', 'Contactado', 'Cotización enviada', 'Negociación', 'Ganado', 'Perdido']
  await expect(stageNames(page)).toHaveText(before)
  await openApplyDialog(page)
  const dialog = page.getByRole('alertdialog', {
    name: 'Todavía no se puede aplicar la plantilla de Barbería',
  })
  await expect(dialog).toBeVisible()
  const blocked = dialog.getByRole('list', { name: 'Etapas con oportunidades' })
  await expect(blocked.getByRole('listitem')).toHaveText([
    /^Contactado: 1 oportunidad/,
    /^Cotización enviada: 1 oportunidad/,
    /^Negociación: 1 oportunidad/,
  ])
  await expect(dialog).toContainText('Mueve sus oportunidades a otra etapa primero.')
  await expect(
    blocked.getByRole('link', { name: 'Ver oportunidades de Contactado' }),
  ).toHaveAttribute('href', `/app/${org}/oportunidades/lista?etapa=${stageId('Contactado')}`)
  await expect(
    dialog.getByRole('button', { name: 'Aplicar plantilla', exact: true }),
  ).toBeDisabled()

  // Cerrar no cambia nada.
  await dialog.getByRole('button', { name: 'Cerrar' }).click()
  await expect(dialog).toBeHidden()
  await expect(stageNames(page)).toHaveText(before)

  // El enlace lleva a la lista filtrada por esa etapa.
  await openApplyDialog(page)
  await blocked.getByRole('link', { name: 'Ver oportunidades de Negociación' }).click()
  await expect(page).toHaveURL(
    new RegExp(`/app/${org}/oportunidades/lista\\?etapa=${stageId('Negociación')}`),
  )
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
})

test('accesibilidad: "Crea tu negocio" con el giro y el diálogo de la plantilla, en escritorio y celular', async ({
  browser,
  tenant,
}) => {
  test.setTimeout(90_000)
  const org = tenant.organizationId
  // Gimnasio: el diálogo muestra la vista previa completa y las etapas con oportunidades.
  localSql(`update public.organizations set sector = 'gym' where id = '${org}';`)

  for (const [width, height, label] of [
    [1280, 800, 'escritorio'],
    [390, 844, 'celular'],
  ] as const) {
    // Cuenta nueva sin negocio: "Crea tu negocio".
    const newContext = await browser.newContext({ viewport: { width, height } })
    const page = await newContext.newPage()
    await signInWithoutBusiness(page, `giro-a11y-${width}`)
    const giro = page.getByRole('combobox', { name: 'Giro del negocio' })
    await expect(giro).toHaveText('Servicios en general')
    await expectAccessible(page, `Crea tu negocio con el giro (${label})`)

    // Lista de giros abierta. Igual que en accessibility.spec.ts: mientras está abierta, Radix pone
    // aria-hidden al resto de la página (axe lo reporta como aria-hidden-focus), pero el foco no puede salir
    // de la lista; solo para este caso se excluye esa regla.
    await giro.click()
    await expect(page.getByRole('listbox')).toBeVisible()
    await expectAccessible(page, `Lista de giros abierta (${label})`, ['aria-hidden-focus'])
    await page.keyboard.press('Escape')
    await expect(page.getByRole('listbox')).toBeHidden()
    await newContext.close()

    // El propietario del negocio de prueba: Configuración → Embudo y el diálogo.
    const ownerContext = await browser.newContext({ viewport: { width, height } })
    const owner = await ownerContext.newPage()
    await signIn(owner, tenant.owner.email)
    await owner.goto(`/app/${org}/configuracion/embudo`)
    await expect(templateCard(owner)).toContainText('Tu giro: Gimnasio.')
    await expectAccessible(owner, `Embudo con la plantilla de tu giro (${label})`)
    await openApplyDialog(owner)
    const dialog = owner.getByRole('alertdialog', {
      name: 'Todavía no se puede aplicar la plantilla de Gimnasio',
    })
    await expect(dialog.getByRole('list', { name: 'Se agregan' })).toBeVisible()
    await expectAccessible(owner, `Diálogo de la plantilla con etapas bloqueadas (${label})`)
    await owner.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await ownerContext.close()
  }
})
