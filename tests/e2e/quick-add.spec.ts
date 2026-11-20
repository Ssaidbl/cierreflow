import type { Locator, Page } from '@playwright/test'

import { expectAccessible } from './support/axe'
import { expect, test } from './support/fixtures'
import { signIn } from './support/helpers'
import { localSql, type Tenant } from './support/local-db'

// "Agregar rápido" (botón de la barra superior): crea el contacto y su oportunidad en un paso
// (public.quick_add_lead, migración 20261119100000). Cada prueba usa su propio negocio (fixture `tenant`, copia de
// "Taller Demo A" que se borra al terminar); la seed no se toca.

const TAG = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
let counter = 0
/** Texto único por prueba (también al repetirlas con --repeat-each). */
const unique = (label: string) => `Q${TAG}${(counter += 1)} ${label}`
const sqlText = (value: string) => `'${value.replaceAll("'", "''")}'`
const MOBILE = { width: 390, height: 844 }

/** Teléfono de CDMX que no choca con los contactos del negocio de prueba. */
function uniquePhone(): { typed: string; e164: string } {
  const a = 1000 + Math.floor(Math.random() * 9000)
  const b = 1000 + Math.floor(Math.random() * 9000)
  return { typed: `55 ${a} ${b}`, e164: `+5255${a}${b}` }
}

async function horizontalOverflow(page: Page): Promise<number> {
  // Expresión como texto: este tsconfig (Node) no incluye los tipos del DOM.
  return Number(
    await page.evaluate(
      'document.documentElement.scrollWidth - document.documentElement.clientWidth',
    ),
  )
}

async function openQuickAdd(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Agregar rápido' }).click()
  const sheet = page.getByRole('dialog', { name: 'Agregar rápido' })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByText('Crea el contacto y su oportunidad en un paso.')).toBeVisible()
  return sheet
}

async function signInToTenant(page: Page, tenant: Tenant) {
  await signIn(page, tenant.member.email)
  await expect(page).toHaveURL(new RegExp(`/app/${tenant.organizationId}$`))
}

test('en el celular, un member agrega contacto y oportunidad en un paso; el doble toque guarda uno solo', async ({
  page,
  tenant,
}) => {
  const lastName = unique('Prueba')
  const name = `Paty ${lastName}`
  const title = unique('Afinación mayor')
  const phone = uniquePhone()
  const org = sqlText(tenant.organizationId)

  await page.setViewportSize(MOBILE)
  await signInToTenant(page, tenant)

  // El botón se ve con su texto completo a 390 px y la barra no se desborda.
  const trigger = page.getByRole('button', { name: 'Agregar rápido' })
  await expect(trigger).toBeVisible()
  await expect(trigger).toHaveText('Agregar rápido')
  const box = await trigger.boundingBox()
  expect(box && box.x + box.width <= MOBILE.width).toBe(true)
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)

  const sheet = await openQuickAdd(page)
  // En el celular el panel sale de abajo.
  await expect(sheet).toHaveAttribute('data-side', 'bottom')
  await expect(sheet.getByLabel('Nombre', { exact: true })).toBeFocused()
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  await expectAccessible(page, 'Agregar rápido (celular)')

  await sheet.getByLabel('Nombre', { exact: true }).fill(name)
  await sheet.getByLabel('Teléfono', { exact: true }).fill(phone.typed)
  await sheet.getByLabel('¿Qué le interesa?').fill(title)
  await sheet.getByLabel('Valor estimado (opcional)').fill('3,500')

  // Doble toque con la petición lenta: la interfaz manda una sola (useSubmitOnce) y la base no duplica.
  let posts = 0
  await page.route('**/rest/v1/rpc/quick_add_lead', async (route) => {
    if (route.request().method() === 'POST') {
      posts += 1
      await new Promise((resolve) => setTimeout(resolve, 600))
    }
    await route.fallback()
  })
  await sheet.getByRole('button', { name: 'Agregar', exact: true }).dblclick()

  await expect(page.getByText(`Agregamos a ${name} con su oportunidad.`)).toHaveCount(1)
  await expect(sheet).toBeHidden()
  expect(posts).toBe(1)

  // "Ver oportunidad" (en el aviso) abre la ficha de la oportunidad nueva.
  await page.getByRole('button', { name: 'Ver oportunidad' }).click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  const leadId = localSql(
    `select id from public.leads where organization_id = ${org} and title = ${sqlText(title)};`,
  )
  expect(new URL(page.url()).pathname).toBe(`/app/${tenant.organizationId}/oportunidades/${leadId}`)

  // Un contacto y una oportunidad, exactamente.
  expect(
    localSql(
      `select count(*) from public.contacts where organization_id = ${org} and phone = ${sqlText(phone.e164)};`,
    ),
  ).toBe('1')
  expect(
    localSql(
      `select count(*) from public.leads where organization_id = ${org} and title = ${sqlText(title)};`,
    ),
  ).toBe('1')
  // El nombre se guarda partido: la primera palabra es el nombre y el resto, los apellidos.
  expect(
    localSql(`
      select first_name || '|' || last_name || '|' || display_name || '|' || (owner_id = ${sqlText(tenant.member.id)})
      from public.contacts where organization_id = ${org} and phone = ${sqlText(phone.e164)};`),
  ).toBe(`Paty|${lastName}|${name}|true`)
  // La oportunidad es de ese contacto, está en la primera etapa abierta ("Nuevo"), es de quien la creó y su
  // próximo seguimiento es en los días de las preferencias del negocio, a las 10:00 de su zona horaria.
  expect(
    localSql(`
      select s.name || '|' || l.value || '|' || (l.owner_id = ${sqlText(tenant.member.id)}) || '|' ||
             to_char(l.next_follow_up_at at time zone st.timezone, 'HH24:MI') || '|' ||
             ((l.next_follow_up_at at time zone st.timezone)::date
               - (now() at time zone st.timezone)::date = st.follow_up_default_days)
      from public.leads l
      join public.contacts c on c.id = l.contact_id
      join public.pipeline_stages s on s.id = l.stage_id
      join public.organization_settings st on st.organization_id = l.organization_id
      where l.organization_id = ${org} and l.title = ${sqlText(title)}
        and c.phone = ${sqlText(phone.e164)} and l.next_follow_up_at is not null;`),
  ).toBe('Nuevo|3500.00|true|10:00|true')

  // El formulario quedó vacío para el siguiente.
  const again = await openQuickAdd(page)
  await expect(again.getByLabel('Nombre', { exact: true })).toHaveValue('')
  await expect(again.getByLabel('Teléfono', { exact: true })).toHaveValue('')
})

test('con el teléfono de un contacto que ya existe, pregunta si es el mismo cliente y no agrega nada sin respuesta', async ({
  page,
  tenant,
}) => {
  const org = sqlText(tenant.organizationId)
  const lucia = 'Lucía Demo Hernández'
  const otherName = `Lucy ${unique('Otra persona')}`
  const otherTitle = unique('Revisión de frenos')
  const otherPhone = uniquePhone()
  const title = unique('Cambio de aceite')
  const countContacts = () =>
    Number(localSql(`select count(*) from public.contacts where organization_id = ${org};`))
  const countLeads = () =>
    Number(localSql(`select count(*) from public.leads where organization_id = ${org};`))
  const contactsBefore = countContacts()
  const leadsBefore = countLeads()
  let posts = 0
  await page.route('**/rest/v1/rpc/quick_add_lead', async (route) => {
    if (route.request().method() === 'POST') posts += 1
    await route.fallback()
  })

  await page.setViewportSize(MOBILE)
  await signInToTenant(page, tenant)
  const sheet = await openQuickAdd(page)
  const phoneField = sheet.getByLabel('Teléfono', { exact: true })
  await sheet.getByLabel('Nombre', { exact: true }).fill(otherName)
  // Lucía Demo Hernández tiene el +525511110001.
  await phoneField.fill('55 1111 0001')
  await sheet.getByLabel('¿Qué le interesa?').fill(otherTitle)

  // (1) Se ve el cliente que ya tiene ese teléfono y la pregunta, con sus dos respuestas.
  const question = sheet.getByRole('group', { name: '¿Agregar la oportunidad a este cliente?' })
  await expect(question).toBeVisible()
  await expect(question).toContainText(lucia)
  await expect(question).toContainText('+52 55 1111 0001')
  await expect(question).toContainText('lucia.demo@example.com')
  await expect(question.getByRole('button', { name: 'Sí, es el mismo' })).toBeVisible()
  await expect(question.getByRole('button', { name: 'No, es otra persona' })).toBeVisible()
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  await expectAccessible(page, 'Agregar rápido con teléfono repetido (celular)')

  // Sin responder, el botón principal (o Enter) no crea nada: dice qué falta y lleva el foco a la pregunta.
  const add = sheet.getByRole('button', { name: 'Agregar', exact: true })
  await add.click()
  await expect(question).toBeFocused()
  await expect(question).toContainText('Primero dinos si es el mismo cliente.')
  await sheet.getByLabel('¿Qué le interesa?').press('Enter')
  await expect(question).toBeFocused()
  await expectAccessible(page, 'Agregar rápido: falta responder si es el mismo cliente (celular)')
  expect(posts).toBe(0)
  expect(countContacts()).toBe(contactsBefore)
  expect(countLeads()).toBe(leadsBefore)

  // (2) "No, es otra persona": el teléfono se borra y queda con el foco, con una ayuda debajo. Con otro número,
  // "Agregar" crea un contacto nuevo y su oportunidad.
  await question.getByRole('button', { name: 'No, es otra persona' }).click()
  await expect(question).toHaveCount(0)
  await expect(phoneField).toHaveValue('')
  await expect(phoneField).toBeFocused()
  await expect(phoneField).toHaveAccessibleDescription(
    `Escribe el teléfono de la otra persona. Ese número ya es de ${lucia}.`,
  )
  // El mismo número otra vez: vuelve la pregunta (no puede ser de un contacto nuevo).
  await phoneField.fill('55 1111 0001')
  await expect(question).toBeVisible()
  await expect(question).not.toContainText('Primero dinos si es el mismo cliente.')
  await phoneField.fill(otherPhone.typed)
  await expect(question).toHaveCount(0)
  await add.click()
  await expect(page.getByText(`Agregamos a ${otherName} con su oportunidad.`)).toBeVisible()
  await expect(sheet).toBeHidden()
  expect(posts).toBe(1)
  expect(countContacts()).toBe(contactsBefore + 1)
  expect(
    localSql(`
      select c.display_name || '|' || c.phone
      from public.leads l join public.contacts c on c.id = l.contact_id
      where l.organization_id = ${org} and l.title = ${sqlText(otherTitle)};`),
  ).toBe(`${otherName}|${otherPhone.e164}`)

  // (3) "Sí, es el mismo" sin "¿Qué le interesa?": no se envía, se pide el dato y la respuesta se recuerda (el
  // botón principal ya dice a quién se agrega).
  const again = await openQuickAdd(page)
  await again.getByLabel('Teléfono', { exact: true }).fill('55 1111 0001')
  const questionAgain = again.getByRole('group', {
    name: '¿Agregar la oportunidad a este cliente?',
  })
  await expect(questionAgain).toContainText(lucia)
  await questionAgain.getByRole('button', { name: 'Sí, es el mismo' }).click()
  await expect(again.getByText('Escribe qué le interesa.')).toBeVisible()
  await expect(again.getByLabel('¿Qué le interesa?')).toBeFocused()
  const addToLucia = again.getByRole('button', { name: `Agregar la oportunidad a ${lucia}` })
  await expect(addToLucia).toBeVisible()
  await expect(again.getByRole('button', { name: 'Agregar', exact: true })).toHaveCount(0)
  expect(posts).toBe(1)

  await again.getByLabel('¿Qué le interesa?').fill(title)
  await addToLucia.click()
  await expect(page.getByText(`Agregamos la oportunidad a ${lucia}.`)).toBeVisible()
  await expect(again).toBeHidden()
  expect(posts).toBe(2)

  // Un solo contacto nuevo en toda la prueba (el de la otra persona); Lucía sigue siendo una y la oportunidad
  // nueva es suya.
  expect(countContacts()).toBe(contactsBefore + 1)
  expect(countLeads()).toBe(leadsBefore + 2)
  expect(
    localSql(
      `select count(*) from public.contacts where organization_id = ${org} and phone = '+525511110001';`,
    ),
  ).toBe('1')
  expect(
    localSql(`
      select count(*) || '|' || string_agg(c.display_name || '|' || s.name, ',')
      from public.leads l
      join public.contacts c on c.id = l.contact_id
      join public.pipeline_stages s on s.id = l.stage_id
      where l.organization_id = ${org} and l.title = ${sqlText(title)};`),
  ).toBe(`1|${lucia}|Nuevo`)
})

test('en escritorio: panel a la derecha, validación en línea, accesible; cerrar conserva lo escrito y Cancelar lo borra', async ({
  page,
  tenant,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await signInToTenant(page, tenant)
  const sheet = await openQuickAdd(page)
  await expect(sheet).toHaveAttribute('data-side', 'right')
  await expectAccessible(page, 'Agregar rápido (escritorio)')

  // Sin datos no se envía y cada campo dice qué falta.
  let posts = 0
  await page.route('**/rest/v1/rpc/quick_add_lead', async (route) => {
    posts += 1
    await route.fallback()
  })
  await sheet.getByRole('button', { name: 'Agregar', exact: true }).click()
  await expect(sheet.getByText('Escribe el nombre.')).toBeVisible()
  await expect(
    sheet.getByText('Escribe un teléfono válido, por ejemplo 55 1234 5678.'),
  ).toBeVisible()
  await expect(sheet.getByText('Escribe qué le interesa.')).toBeVisible()
  await sheet.getByLabel('Teléfono', { exact: true }).fill('123')
  await sheet.getByLabel('Valor estimado (opcional)').fill('abc')
  await sheet.getByRole('button', { name: 'Agregar', exact: true }).click()
  await expect(
    sheet.getByText('Escribe un teléfono válido, por ejemplo 55 1234 5678.'),
  ).toBeVisible()
  await expect(sheet.getByText('Escribe un monto válido, por ejemplo 12,500.00.')).toBeVisible()
  expect(posts).toBe(0)

  // Cerrar el panel (Escape o un clic fuera) conserva lo escrito; "Cancelar" lo borra.
  await sheet.getByLabel('Nombre', { exact: true }).fill('Borrador')
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  const reopened = await openQuickAdd(page)
  await expect(reopened.getByLabel('Nombre', { exact: true })).toHaveValue('Borrador')
  await reopened.getByRole('button', { name: 'Cancelar' }).click()
  await expect(reopened).toBeHidden()
  const fresh = await openQuickAdd(page)
  await expect(fresh.getByLabel('Nombre', { exact: true })).toHaveValue('')
  expect(posts).toBe(0)
})

test('al guardar, el panel se cierra sin mostrar un instante el aviso de contacto repetido', async ({
  page,
  tenant,
}) => {
  const name = `Mariana ${unique('Treviño')}`
  const phone = uniquePhone()

  await page.setViewportSize(MOBILE)
  await signInToTenant(page, tenant)
  const sheet = await openQuickAdd(page)

  // La revisión de nombre ya corrió con este nombre (sin coincidencias) antes de guardar.
  const nameChecked = page.waitForResponse(
    (response) =>
      response.url().includes('/rest/v1/rpc/find_contact_duplicates') &&
      (response.request().postData() ?? '').includes(name),
  )
  await sheet.getByLabel('Nombre', { exact: true }).fill(name)
  await nameChecked
  await sheet.getByLabel('Teléfono', { exact: true }).fill(phone.typed)
  await sheet.getByLabel('¿Qué le interesa?').fill(unique('Golpe en defensa'))
  await expect(sheet.getByText('Parece que este contacto ya existe')).toHaveCount(0)

  // Cualquier aparición del aviso, aunque dure unos milisegundos mientras el panel se cierra, queda anotada.
  // (Expresión como texto: este tsconfig no incluye los tipos del DOM.)
  await page.evaluate(`(() => {
    window.__duplicateAlertSeen = false
    const check = () => {
      if ((document.body.textContent || '').includes('Parece que este contacto ya existe')) {
        window.__duplicateAlertSeen = true
      }
    }
    new MutationObserver(check).observe(document.body, { childList: true, subtree: true, characterData: true })
  })()`)

  await sheet.getByRole('button', { name: 'Agregar', exact: true }).click()
  await expect(page.getByText(`Agregamos a ${name} con su oportunidad.`)).toBeVisible()
  await expect(sheet).toBeHidden()
  // Más que la pausa de la revisión (400 ms) y la nueva consulta después de guardar.
  await page.waitForTimeout(1500)
  expect(await page.evaluate('window.__duplicateAlertSeen')).toBe(false)

  // Al volver a abrirlo, vacío y sin aviso; con el mismo nombre, el aviso sí sale (el contacto ya existe).
  const again = await openQuickAdd(page)
  await expect(again.getByLabel('Nombre', { exact: true })).toHaveValue('')
  await expect(again.getByText('Parece que este contacto ya existe')).toHaveCount(0)
  await again.getByLabel('Nombre', { exact: true }).fill(name)
  await expect(again.getByText('Parece que este contacto ya existe')).toBeVisible()
})
