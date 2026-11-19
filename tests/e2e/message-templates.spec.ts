import type { Page } from '@playwright/test'

import { expectAccessible } from './support/axe'
import { expect, test } from './support/fixtures'
import { signIn } from './support/helpers'
import { localSql, type Tenant } from './support/local-db'

// Configuración → Mensajes: las plantillas de WhatsApp del negocio. Owner y Admin las crean, editan y eliminan;
// todo el equipo las usa al escribirle a un cliente. Un negocio nuevo (giro "Servicios en general") trae 5.

const PRELOADED = [
  'Primer contacto',
  'Seguimiento de cotización',
  'Recordatorio de cita',
  'Reactivar cliente',
  'Agradecimiento',
]

const literal = (value: string) => `'${value.replaceAll("'", "''")}'`

/**
 * El negocio de prueba tiene pendientes: el aviso flotante de seguimientos (FollowUpNotifier) saldría abajo a la
 * derecha, encima del panel. Al iniciar sesión se llega al Inicio, que cuenta como avisado en esta pestaña; se
 * espera a que quede anotado (sessionStorage) antes de ir a otra pantalla.
 */
async function signInAsOwner(page: Page, tenant: Tenant) {
  await signIn(page, tenant.owner.email)
  await expect
    .poll(() =>
      page.evaluate<boolean>(
        `Object.keys(sessionStorage).some((key) => key.startsWith('cierreflow.followUpsNotified.'))`,
      ),
    )
    .toBe(true)
}

test('el owner crea, edita y elimina una plantilla; la bitácora lo registra', async ({
  page,
  tenant,
}) => {
  await signInAsOwner(page, tenant)
  await page.goto(`/app/${tenant.organizationId}`)
  await page.getByRole('link', { name: 'Configuración', exact: true }).click()
  const sections = page.getByRole('navigation', { name: 'Secciones de configuración' })
  await sections.getByRole('link', { name: 'Mensajes' }).click()
  await expect(page).toHaveURL(new RegExp(`/app/${tenant.organizationId}/configuracion/mensajes$`))
  await expect(page.getByRole('heading', { level: 2, name: 'Mensajes de WhatsApp' })).toBeVisible()
  await expect(page.getByText('CierreFlow solo abre WhatsApp con el texto listo')).toBeVisible()

  // Las 5 plantillas del giro, en orden, con las variables como etiquetas.
  const names = page.getByTestId('message-template-name')
  await expect(names).toHaveText(PRELOADED)
  await expect(page.getByTestId('message-templates-count')).toHaveText(
    '5 plantillas de 50 posibles.',
  )
  await expect(
    page.getByTestId('message-template').first().locator('code', { hasText: '{nombre}' }),
  ).toBeVisible()

  // Nueva plantilla con los botones de variables: se insertan donde está el cursor.
  await page.getByRole('button', { name: 'Nueva plantilla' }).click()
  const sheet = page.getByRole('dialog', { name: 'Nueva plantilla' })
  await sheet.getByLabel('Nombre', { exact: true }).fill('Confirmar visita')
  const body = sheet.getByLabel('Mensaje', { exact: true })
  await body.fill('Hola , ¿cómo estás?')
  await body.press('Home')
  for (let i = 0; i < 5; i += 1) await body.press('ArrowRight')
  await sheet.getByRole('button', { name: 'Insertar {nombre}' }).click()
  await expect(body).toHaveValue('Hola {nombre}, ¿cómo estás?')
  await expect(body).toBeFocused()
  await body.press('End')
  await page.keyboard.type(' Soy ')
  await sheet.getByRole('button', { name: 'Insertar {responsable}' }).click()
  await expect(body).toBeFocused()
  await page.keyboard.type(' de ')
  // También con el teclado.
  await sheet.getByRole('button', { name: 'Insertar {negocio}' }).focus()
  await page.keyboard.press('Enter')
  await expect(body).toBeFocused()
  await page.keyboard.type('.')
  const text = 'Hola {nombre}, ¿cómo estás? Soy {responsable} de {negocio}.'
  await expect(body).toHaveValue(text)
  await expect(sheet.getByTestId('message-template-body-count')).toContainText(
    `${text.length}/1000`,
  )
  await sheet.getByRole('button', { name: 'Crear plantilla' }).click()
  await expect(page.getByText('Creamos la plantilla "Confirmar visita".')).toBeVisible()
  await expect(sheet).toBeHidden()
  // El foco vuelve al botón que abrió el panel (no al inicio de la página).
  await expect(page.getByRole('button', { name: 'Nueva plantilla' })).toBeFocused()
  await expect(names).toHaveText([...PRELOADED, 'Confirmar visita'])
  const created = page.getByTestId('message-template').filter({ hasText: 'Confirmar visita' })
  await expect(created.locator('code')).toHaveText(['{nombre}', '{responsable}', '{negocio}'])
  expect(
    localSql(
      `select body from public.message_templates where organization_id = ${literal(tenant.organizationId)} and name = 'Confirmar visita';`,
    ),
  ).toBe(text)

  // Validación en línea: nombre repetido (sin importar mayúsculas) y variables que no existen.
  await page.getByRole('button', { name: 'Nueva plantilla' }).click()
  await sheet.getByLabel('Nombre', { exact: true }).fill('confirmar VISITA')
  await sheet.getByLabel('Mensaje', { exact: true }).fill('Hola {cliente}')
  await sheet.getByRole('button', { name: 'Crear plantilla' }).click()
  await expect(
    sheet.getByText(
      'Usa solo estas variables: {nombre}, {negocio}, {servicio}, {monto}, {responsable}.',
    ),
  ).toBeVisible()
  await sheet.getByLabel('Mensaje', { exact: true }).fill('Hola {nombre}')
  await sheet.getByRole('button', { name: 'Crear plantilla' }).click()
  await expect(sheet.getByText('Ya hay una plantilla con ese nombre.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Cancelar' }).click()
  await expect(sheet).toBeHidden()
  await expect(page.getByRole('button', { name: 'Nueva plantilla' })).toBeFocused()
  expect(
    localSql(
      `select count(*) from public.message_templates where organization_id = ${literal(tenant.organizationId)} and lower(name) = 'confirmar visita';`,
    ),
  ).toBe('1')

  // Editar: cambia el nombre.
  await page.getByRole('button', { name: 'Editar la plantilla Confirmar visita' }).click()
  const editSheet = page.getByRole('dialog', { name: 'Editar plantilla' })
  const editName = editSheet.getByLabel('Nombre', { exact: true })
  await expect(editName).toHaveValue('Confirmar visita')
  await expect(editSheet.getByLabel('Mensaje', { exact: true })).toHaveValue(text)
  await editName.fill('Confirmar cita de servicio')
  await editSheet.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(
    page.getByText('Guardamos los cambios de "Confirmar cita de servicio".'),
  ).toBeVisible()
  await expect(names).toHaveText([...PRELOADED, 'Confirmar cita de servicio'])
  await expect(
    page.getByRole('button', { name: 'Editar la plantilla Confirmar cita de servicio' }),
  ).toBeFocused()

  // Eliminar, con confirmación.
  await page
    .getByRole('button', { name: 'Eliminar la plantilla Confirmar cita de servicio' })
    .click()
  const confirm = page.getByRole('alertdialog')
  await expect(confirm).toContainText('¿Eliminar la plantilla "Confirmar cita de servicio"?')
  await confirm.getByRole('button', { name: 'Eliminar plantilla' }).click()
  await expect(
    page.getByText('Eliminamos la plantilla "Confirmar cita de servicio".'),
  ).toBeVisible()
  await expect(names).toHaveText(PRELOADED)

  // La bitácora (Datos del negocio y plan) lo cuenta.
  await page.goto(`/app/${tenant.organizationId}/configuracion/bitacora?tipo=negocio`)
  const entries = page.getByTestId('audit-entry')
  await expect(
    entries.filter({ hasText: 'Creó la plantilla de mensaje "Confirmar visita"' }),
  ).toBeVisible()
  await expect(
    entries.filter({
      hasText: 'Cambió el nombre de la plantilla "Confirmar visita" a "Confirmar cita de servicio"',
    }),
  ).toBeVisible()
  await expect(
    entries.filter({ hasText: 'Eliminó la plantilla "Confirmar cita de servicio"' }),
  ).toBeVisible()
})

test('un member no entra a Mensajes', async ({ page, tenant }) => {
  await signIn(page, tenant.member.email)
  await page.goto(`/app/${tenant.organizationId}/configuracion/mensajes`)
  await expect(
    page.getByRole('heading', { name: 'Solo para el propietario y los administradores' }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Nueva plantilla' })).toHaveCount(0)
  await expect(page.getByTestId('message-template')).toHaveCount(0)
})

test('Mensajes: accesible y sin desbordes en escritorio y en el celular', async ({
  page,
  tenant,
}) => {
  await signInAsOwner(page, tenant)
  const names = page.getByTestId('message-template-name')
  const overflow = () =>
    page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth')

  for (const [width, height, label] of [
    [1280, 900, ''],
    [390, 844, ' (celular)'],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(`/app/${tenant.organizationId}/configuracion/mensajes`)
    await expect(names).toHaveCount(5)
    await expectAccessible(page, `Configuración: mensajes${label}`)
    await expect.poll(overflow).toBe(0)

    await page.getByRole('button', { name: 'Nueva plantilla' }).click()
    await expect(page.getByRole('dialog', { name: 'Nueva plantilla' })).toBeVisible()
    await expectAccessible(page, `Panel "Nueva plantilla"${label}`)
    await expect.poll(overflow).toBe(0)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Nueva plantilla' })).toBeHidden()

    await page.getByRole('button', { name: 'Eliminar la plantilla Agradecimiento' }).click()
    await expect(page.getByRole('alertdialog')).toBeVisible()
    await expectAccessible(page, `Diálogo "Eliminar plantilla"${label}`)
    await page.getByRole('button', { name: 'Cancelar' }).click()
    await expect(page.getByRole('alertdialog')).toBeHidden()
  }
  // Cancelar no borró nada.
  await expect(names).toHaveText(PRELOADED)
})
