import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { ORG_ID_IN_URL, signIn, uniqueEmail } from './support/helpers'
import { createConfirmedUser, deleteUser, localSql } from './support/local-db'

// Sesión 7: equipo y configuración. Cada prueba crea sus propias cuentas y su negocio (la Org A de la seed ya
// tiene 3 de 3 lugares y su embudo lo usan otras pruebas), y los borra al final.

const PASSWORD = 'Prueba1234'
const RUN = `${Date.now()}${Math.floor(Math.random() * 1e6)}`
const createdUsers: string[] = []

const envFile = readFileSync('.env.local', 'utf8')
function localEnv(key: string): string {
  const value = new RegExp(`^${key}=(.+)$`, 'm').exec(envFile)?.[1]?.trim()
  if (!value) throw new Error(`Falta ${key} en .env.local (pnpm env:local)`)
  return value
}

test.afterAll(() => {
  // Primero los dueños (borrar el negocio quita también a sus miembros).
  for (const id of createdUsers.reverse()) deleteUser(id)
})

function newUser(prefix: string, name: string) {
  const email = uniqueEmail(prefix)
  createdUsers.push(createConfirmedUser(email, PASSWORD, name))
  return email
}

async function createBusiness(page: Page, name: string): Promise<string> {
  await expect(page.getByRole('heading', { name: 'Crea tu negocio' })).toBeVisible()
  await page.getByLabel('Nombre del negocio').fill(name)
  await page.getByRole('button', { name: 'Crear mi negocio' }).click()
  await page.waitForURL(ORG_ID_IN_URL)
  return ORG_ID_IN_URL.exec(new URL(page.url()).pathname)?.[1] ?? ''
}

test('invitar por enlace → aceptar con otra cuenta → aparece en el equipo con su rol; un Admin solo invita como Miembro', async ({
  page,
  browser,
}) => {
  const business = `Negocio Equipo E2E ${RUN}`
  const ownerEmail = newUser('owner', 'Dueña E2E')
  const inviteeEmail = newUser('invitado', 'Invitado E2E')

  // El owner crea su negocio y genera el enlace.
  await signIn(page, ownerEmail, PASSWORD)
  const organizationId = await createBusiness(page, business)
  await page.getByRole('link', { name: 'Equipo', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Equipo' })).toBeVisible()
  await expect(page.getByTestId('member-capacity')).toHaveText(/Lugares ocupados: 1 de 3/)

  await page.getByLabel('Correo de la persona').fill(inviteeEmail)
  await page.getByRole('combobox', { name: 'Rol' }).click()
  await page.getByRole('option', { name: 'Administrador' }).click()
  await page.getByRole('button', { name: 'Crear enlace de invitación' }).click()
  const linkInput = page.getByLabel('Enlace de invitación')
  await expect(linkInput).toHaveValue(/\/invitacion#token=[0-9a-f]{64}$/)
  const link = await linkInput.inputValue()
  await expect(
    page.getByTestId('pending-invitation-row').filter({ hasText: inviteeEmail }),
  ).toBeVisible()
  await expect(page.getByTestId('member-capacity')).toHaveText(
    /Lugares ocupados: 2 de 3 \(incluye 1 invitación pendiente\)/,
  )
  // El propietario no puede salir (ni quitarse) sin transferir la propiedad: se le explica.
  await expect(page.getByRole('button', { name: `Salir de ${business}` })).toBeDisabled()
  await expect(
    page.getByText('Eres el propietario: para salir, primero transfiere la propiedad'),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: /^Acciones para Dueña E2E/ })).toHaveCount(0)

  // La persona invitada abre el enlace en otro navegador, sin sesión.
  const context = await browser.newContext()
  const guest = await context.newPage()
  await guest.goto(link)
  await expect(guest.getByRole('heading', { name: `Te invitaron a ${business}` })).toBeVisible()
  await expect(guest.getByText('Entrarás como Administrador.')).toBeVisible()
  // El token desaparece de la barra de direcciones (y de esa entrada del historial) en cuanto se lee.
  expect(new URL(guest.url()).pathname).toBe('/invitacion')
  expect(await guest.evaluate('window.location.hash')).toBe('')
  expect(guest.url()).not.toContain('token')

  // Inicia sesión con el correo invitado y regresa a la invitación.
  await guest.getByRole('link', { name: 'Iniciar sesión' }).click()
  await expect(guest).toHaveURL(/\/login\?next=%2Finvitacion$/)
  await guest.getByLabel('Correo').fill(inviteeEmail)
  await guest.getByLabel('Contraseña').fill(PASSWORD)
  await guest.getByRole('button', { name: 'Iniciar sesión' }).click()
  await expect(guest).toHaveURL(/\/invitacion$/)
  await guest.getByRole('button', { name: 'Aceptar invitación' }).click()
  await guest.waitForURL(`**/app/${organizationId}`)
  await expect(guest.getByText(`Ya eres parte de ${business}`)).toBeVisible()

  // Aparece en el equipo con su rol.
  await guest.getByRole('link', { name: 'Equipo', exact: true }).click()
  await expect(
    guest.getByTestId('team-member-row').filter({ hasText: inviteeEmail }),
  ).toContainText('Administrador')

  // Un Admin solo invita como Miembro: no hay selector de rol…
  await expect(guest.getByRole('combobox', { name: 'Rol' })).toHaveCount(0)
  await expect(guest.getByLabel('Rol')).toHaveValue('Miembro')
  await expect(
    guest.getByText('Como administrador, solo puedes invitar como Miembro.'),
  ).toBeVisible()
  // …y saltarse la interfaz tampoco funciona: la base lo rechaza con su sesión real.
  const direct = await guest.evaluate(
    async ({ url, key, orgId }) => {
      const storageKey = Object.keys(localStorage).find((item) => /^sb-.+-auth-token$/.test(item))
      const session = JSON.parse(localStorage.getItem(storageKey ?? '') ?? '{}') as {
        access_token?: string
      }
      const result = await fetch(`${url}/rest/v1/rpc/create_invitation`, {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${session.access_token ?? ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          p_organization_id: orgId,
          p_email: 'otro.admin@example.com',
          p_role: 'admin',
        }),
      })
      return { status: result.status, body: await result.text() }
    },
    {
      url: localEnv('VITE_SUPABASE_URL'),
      key: localEnv('VITE_SUPABASE_PUBLISHABLE_KEY'),
      orgId: organizationId,
    },
  )
  expect(direct.status, direct.body).toBe(403)
  expect(direct.body).toContain('42501')
  expect(
    localSql(
      `select count(*) from public.organization_invitations where organization_id = '${organizationId}' and role = 'admin' and accepted_at is null`,
    ),
  ).toBe('0')

  // El owner también lo ve, y la invitación ya no está pendiente.
  await page.reload()
  await expect(page.getByTestId('team-member-row').filter({ hasText: inviteeEmail })).toContainText(
    'Administrador',
  )
  await expect(page.getByTestId('pending-invitation-row')).toHaveCount(0)

  // La bitácora registra la invitación y la entrada al equipo.
  await page.getByRole('link', { name: 'Configuración', exact: true }).click()
  await page.getByRole('link', { name: 'Bitácora' }).click()
  await expect(
    page
      .getByTestId('audit-entry')
      .filter({ hasText: `Invitó a ${inviteeEmail} como Administrador` }),
  ).toBeVisible()
  await expect(
    page
      .getByTestId('audit-entry')
      .filter({ hasText: `Invitado E2E (${inviteeEmail}) entró al equipo como Administrador` }),
  ).toBeVisible()
  await context.close()
})

test('un Member no ve la configuración; un Admin sí', async ({ page, browser }) => {
  await signIn(page, 'member.a@example.com')
  const orgA = ORG_ID_IN_URL.exec(new URL(page.url()).pathname)?.[1] ?? ''
  await expect(page.getByRole('link', { name: 'Equipo', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Configuración', exact: true })).toHaveCount(0)

  for (const section of ['', '/negocio', '/embudo', '/plan', '/bitacora']) {
    await page.goto(`/app/${orgA}/configuracion${section}`)
    await expect(
      page.getByRole('heading', { name: 'Solo para el propietario y los administradores' }),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Guardar cambios' })).toHaveCount(0)
  }
  // En el equipo, un member no tiene acciones ni puede invitar.
  await page.goto(`/app/${orgA}/equipo`)
  await expect(page.getByTestId('team-member-row')).toHaveCount(3)
  await expect(page.getByRole('button', { name: /^Acciones para/ })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Invitar a alguien' })).toHaveCount(0)

  const context = await browser.newContext()
  const admin = await context.newPage()
  await signIn(admin, 'admin.a@example.com')
  await admin.getByRole('link', { name: 'Configuración', exact: true }).click()
  await expect(admin.getByRole('heading', { level: 2, name: 'Datos del negocio' })).toBeVisible()
  // La Org A está llena: el admin ve por qué no puede invitar.
  await admin.getByRole('link', { name: 'Equipo', exact: true }).click()
  await expect(admin.getByText('Ya no hay lugares en tu plan')).toBeVisible()
  // Un admin solo puede quitar a members: nunca ve "Cambiar rol" ni "Transferir la propiedad", y no tiene
  // acciones sobre el propietario.
  await expect(admin.getByRole('button', { name: /^Acciones para Olga Demo/ })).toHaveCount(0)
  await admin.getByRole('button', { name: /^Acciones para Mara Demo/ }).click()
  await expect(admin.getByRole('menuitem', { name: 'Quitar del equipo' })).toBeVisible()
  await expect(admin.getByRole('menuitem', { name: /Cambiar rol/ })).toHaveCount(0)
  await expect(admin.getByRole('menuitem', { name: /Transferir/ })).toHaveCount(0)
  await admin.keyboard.press('Escape')
  await context.close()
})

test('editar el embudo (renombrar, agregar, reordenar y eliminar) se ve en el Kanban y persiste', async ({
  page,
}) => {
  const ownerEmail = newUser('embudo', 'Dueño Embudo E2E')
  await signIn(page, ownerEmail, PASSWORD)
  const organizationId = await createBusiness(page, `Negocio Embudo E2E ${RUN}`)
  // Una oportunidad en "Nuevo" (el tablero vacío no muestra columnas, y así se prueba que una etapa con
  // oportunidades no se puede eliminar).
  localSql(`
    with c as (
      insert into public.contacts (organization_id, first_name, created_by)
      select '${organizationId}', 'Cliente Embudo E2E', created_by from public.organizations where id = '${organizationId}'
      returning id, organization_id, created_by)
    insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, created_by)
    select c.organization_id, c.id, p.id, s.id, 'Oportunidad Embudo E2E', c.created_by
    from c join public.pipelines p on p.organization_id = c.organization_id
    join public.pipeline_stages s on s.pipeline_id = p.id and s.name = 'Nuevo';
  `)

  await page.goto(`/app/${organizationId}/configuracion/embudo`)
  const stageNames = page.getByTestId('pipeline-stage-name')
  await expect(stageNames).toHaveText([
    'Nuevo',
    'Contactado',
    'Cotización enviada',
    'Negociación',
    'Ganado',
    'Perdido',
  ])

  // Renombrar.
  await page.getByRole('button', { name: 'Renombrar la etapa Contactado' }).click()
  await page.getByLabel('Nuevo nombre para Contactado').fill('Primer contacto')
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(page.getByText('La etapa ahora se llama "Primer contacto".')).toBeVisible()

  // Agregar (queda antes de Ganado y Perdido) y subirla un lugar.
  await page.getByLabel('Agregar una etapa').fill('Visita técnica')
  await page.getByRole('button', { name: 'Agregar etapa' }).click()
  await expect(stageNames).toHaveText([
    'Nuevo',
    'Primer contacto',
    'Cotización enviada',
    'Negociación',
    'Visita técnica',
    'Ganado',
    'Perdido',
  ])
  await page.getByRole('button', { name: 'Subir la etapa Visita técnica' }).click()
  await expect(stageNames).toHaveText([
    'Nuevo',
    'Primer contacto',
    'Cotización enviada',
    'Visita técnica',
    'Negociación',
    'Ganado',
    'Perdido',
  ])

  // Un nombre repetido se avisa en línea.
  await page.getByLabel('Agregar una etapa').fill('nuevo')
  await page.getByRole('button', { name: 'Agregar etapa' }).click()
  await expect(page.getByText('Ya hay una etapa con ese nombre.')).toBeVisible()

  // Una etapa con oportunidades no se elimina: el diálogo explica qué hacer.
  await expect(page.getByTestId('pipeline-stage').first()).toContainText('1 oportunidad')
  await page.getByRole('button', { name: 'Eliminar la etapa Nuevo' }).click()
  await expect(page.getByRole('alertdialog')).toContainText(
    'Tiene 1 oportunidad (contando las de la papelera). Muévela a otra etapa',
  )
  await expect(page.getByRole('button', { name: 'Eliminar etapa' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Entendido' }).click()

  // Eliminar una etapa sin oportunidades. Ganado y Perdido no tienen botón de eliminar.
  await expect(page.getByRole('button', { name: 'Eliminar la etapa Ganado' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Eliminar la etapa Perdido' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Eliminar la etapa Negociación' }).click()
  await page.getByRole('button', { name: 'Eliminar etapa' }).click()
  const finalOrder = [
    'Nuevo',
    'Primer contacto',
    'Cotización enviada',
    'Visita técnica',
    'Ganado',
    'Perdido',
  ]
  await expect(stageNames).toHaveText(finalOrder)

  // Persiste después de recargar.
  await page.reload()
  await expect(stageNames).toHaveText(finalOrder)

  // El tablero muestra las columnas nuevas, en el mismo orden.
  await page.getByRole('link', { name: 'Oportunidades', exact: true }).click()
  const board = page.getByRole('region', { name: 'Tablero de oportunidades' })
  await expect(board.getByRole('heading', { level: 2 })).toHaveText(finalOrder)

  // Y la bitácora lo cuenta.
  await page.goto(`/app/${organizationId}/configuracion/bitacora?tipo=embudo`)
  const entries = page.getByTestId('audit-entry')
  await expect(entries.filter({ hasText: 'Eliminó la etapa "Negociación"' })).toBeVisible()
  await expect(
    entries.filter({ hasText: 'Cambió el orden de las etapas del embudo' }),
  ).toBeVisible()
  await expect(entries.filter({ hasText: 'Agregó la etapa "Visita técnica"' })).toBeVisible()
  await expect(
    entries.filter({ hasText: 'Renombró la etapa "Contactado" a "Primer contacto"' }),
  ).toBeVisible()
})

test('integraciones dicen "Próximamente"; el plan ya es real y explica cómo cambiarlo', async ({
  page,
}) => {
  await signIn(page, 'owner.a@example.com')
  const orgA = ORG_ID_IN_URL.exec(new URL(page.url()).pathname)?.[1] ?? ''
  await page.goto(`/app/${orgA}/configuracion/integraciones`)
  const cards = page.getByTestId('integration-card')
  await expect(cards).toHaveCount(3)
  for (const name of ['WhatsApp', 'Pagos', 'Correo']) {
    const card = cards.filter({ hasText: name })
    await expect(card).toContainText('Próximamente')
    await expect(card.getByRole('button')).toHaveCount(0)
    await expect(card.getByRole('link')).toHaveCount(0)
  }

  // Plan Fundador (2026-11-19): el plan lo asigna CierreFlow; ya no hay un botón deshabilitado ni "Próximamente".
  await page.getByRole('link', { name: 'Plan y uso' }).click()
  await expect(page.getByRole('heading', { name: 'Plan actual: Gratis' })).toBeVisible()
  await expect(page.getByTestId('plan-status')).toHaveText('Activo')
  await expect(page.getByTestId('plan-price')).toHaveText('Sin costo.')
  await expect(page.getByRole('link', { name: 'cierreflow.contacto@gmail.com' })).toHaveAttribute(
    'href',
    'mailto:cierreflow.contacto@gmail.com',
  )
  await expect(page.getByText('Próximamente')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Cambiar plan' })).toHaveCount(0)
  const members = page.getByRole('meter', { name: 'Personas en el equipo' })
  await expect(members).toHaveAttribute('aria-valuenow', '3')
  await expect(members).toHaveAttribute('aria-valuemax', '3')
})

test('datos del negocio: RFC y dirección opcionales; un RFC inválido se rechaza en línea', async ({
  page,
}) => {
  const ownerEmail = newUser('rfc', 'Dueño RFC E2E')
  await signIn(page, ownerEmail, PASSWORD)
  const organizationId = await createBusiness(page, `Negocio RFC E2E ${RUN}`)
  await page.goto(`/app/${organizationId}/configuracion/negocio`)

  await page.getByLabel('RFC (opcional)').fill('ABC123')
  await page.getByLabel('Código postal (opcional)').fill('0600')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByText(/^Escribe un RFC válido/)).toBeVisible()
  await expect(page.getByText('El código postal tiene 5 números.')).toBeVisible()
  expect(
    localSql(
      `select coalesce(tax_id, '-') from public.organizations where id = '${organizationId}'`,
    ),
  ).toBe('-')

  // Con espacios, guiones y minúsculas: se guarda normalizado.
  await page.getByLabel('RFC (opcional)').fill('abc-010203 xy9')
  await page.getByLabel('Dirección (opcional)').fill('Av. Juárez 10, Col. Centro')
  await page.getByLabel('Código postal (opcional)').fill('72000')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByText('Guardamos los datos del negocio.')).toBeVisible()
  expect(
    localSql(
      `select tax_id || '|' || address_line || '|' || postal_code from public.organizations where id = '${organizationId}'`,
    ),
  ).toBe('ABC010203XY9|Av. Juárez 10, Col. Centro|72000')
  await page.reload()
  await expect(page.getByLabel('RFC (opcional)')).toHaveValue('ABC010203XY9')
})
