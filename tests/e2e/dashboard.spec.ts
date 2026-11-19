import { expect, test, type Page } from '@playwright/test'

import { ORG_ID_IN_URL, signIn, uniqueEmail } from './support/helpers'
import { createConfirmedUser, deleteUser } from './support/local-db'

// Sesión 8: panel de Inicio. Cada prueba usa su propia cuenta y su negocio nuevo (los números de la Org A de la
// seed cambian con las demás pruebas), y los borra al final.

const PASSWORD = 'Prueba1234'
const RUN = `${Date.now()}${Math.floor(Math.random() * 1e6)}`
const createdUsers: string[] = []

test.afterAll(() => {
  for (const id of createdUsers) deleteUser(id)
})

async function newBusiness(page: Page, prefix: string): Promise<string> {
  const email = uniqueEmail(prefix)
  createdUsers.push(createConfirmedUser(email, PASSWORD, 'Dueña Panel E2E'))
  await signIn(page, email, PASSWORD)
  await expect(page.getByRole('heading', { name: 'Crea tu negocio' })).toBeVisible()
  await page.getByLabel('Nombre del negocio').fill(`Negocio Panel E2E ${prefix} ${RUN}`)
  await page.getByRole('button', { name: 'Crear mi negocio' }).click()
  await page.waitForURL(ORG_ID_IN_URL)
  return ORG_ID_IN_URL.exec(new URL(page.url()).pathname)?.[1] ?? ''
}

const value = (page: Page, testId: string) => page.getByTestId(`${testId}-value`)

/**
 * Elige una opción de un Select de Radix. Con la página ocupada (toda la suite en paralelo), el primer clic
 * puede llegar mientras la ficha se vuelve a pintar y el menú no se abre, o la opción se vuelve a dibujar entre
 * encontrarla y hacer clic ("element was detached", visto en CI el 2026-11-19): se reintenta todo hasta que el
 * campo muestre la opción elegida.
 */
async function choose(page: Page, combobox: string, option: string) {
  const field = page.getByRole('combobox', { name: combobox })
  const target = page.getByRole('option', { name: option })
  await expect(async () => {
    if (!(await target.isVisible())) await field.click()
    await target.click({ timeout: 2_000 })
    await expect(field).toContainText(option, { timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
}

test('negocio nuevo: el Inicio muestra los pasos para empezar, sin números vacíos', async ({
  page,
}) => {
  await newBusiness(page, 'vacio')
  const steps = page.getByTestId('dashboard-getting-started')
  await expect(steps.getByRole('heading', { name: 'Empieza en 3 pasos' })).toBeVisible()
  await expect(steps).toContainText('1. Registra tu primer contacto')
  await expect(steps).toContainText('2. Crea una oportunidad para ese contacto')
  await expect(steps).toContainText('3. Muévela por el embudo hasta "Ganado"')
  await expect(steps.getByText('(pendiente)')).toHaveCount(3)
  // Sin tarjetas en cero ni selector de periodo: todavía no hay nada que medir.
  await expect(page.getByTestId('dashboard-sales')).toHaveCount(0)
  await expect(page.getByTestId('dashboard-contacts')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'Periodo' })).toHaveCount(0)

  // El botón lleva al siguiente paso.
  await steps.getByRole('link', { name: 'Agregar contacto' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Nuevo contacto' })).toBeVisible()
})

test('crear contacto → oportunidad → ganarla → la venta aparece en el Inicio (una cotización no cuenta)', async ({
  page,
}) => {
  const organizationId = await newBusiness(page, 'venta')
  const client = `Cliente Panel ${RUN}`
  const sale = `Venta Panel ${RUN}`
  const quote = `Cotización Panel ${RUN}`

  // Contacto.
  await page.goto(`/app/${organizationId}/contactos/nuevo`)
  await page.getByLabel('Nombre', { exact: true }).fill(client)
  await page.getByRole('button', { name: 'Guardar contacto' }).click()
  await expect(page.getByRole('heading', { level: 1, name: client })).toBeVisible()

  // Con un contacto, el Inicio ya marca el primer paso y muestra los números de hoy.
  await page.getByRole('link', { name: 'Inicio', exact: true }).click()
  const steps = page.getByTestId('dashboard-getting-started')
  await expect(steps.getByText('(hecho)')).toHaveCount(1)
  await expect(value(page, 'dashboard-contacts')).toHaveText('1')

  // Dos oportunidades: una que se ganará y una cotización enviada (que no es venta).
  for (const [title, amount, stage] of [
    [sale, '12500', null],
    [quote, '8000', 'Cotización enviada'],
  ] as const) {
    await page.goto(`/app/${organizationId}/oportunidades/nueva`)
    await page.getByLabel('Contacto', { exact: true }).fill(client)
    await page.getByRole('button', { name: `Elegir a ${client}` }).click()
    await page.getByLabel('Servicio de interés').fill(title)
    await page.getByLabel('Valor estimado sin IVA (MXN) (opcional)').fill(amount)
    if (stage) {
      await choose(page, 'Etapa', stage)
    }
    await page.getByRole('button', { name: 'Guardar oportunidad' }).click()
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  }

  // Antes de ganar: $0 en ventas, 2 activas, y la cotización suma al embudo, no a las ventas.
  await page.getByRole('link', { name: 'Inicio', exact: true }).click()
  await expect(page.getByTestId('dashboard-sales-amount')).toHaveText('$0.00')
  await expect(value(page, 'dashboard-active')).toHaveText('2')
  await expect(
    page.getByTestId('dashboard-stage-value').filter({ hasText: 'Cotización enviada' }),
  ).toContainText('$8,000.00')

  // Ganar la venta desde su ficha.
  await page.goto(`/app/${organizationId}/oportunidades/lista`)
  await page.getByRole('link', { name: sale }).click()
  await choose(page, 'Etapa', 'Ganado')
  await expect(page.getByText(`Movimos "${sale}" a Ganado.`)).toBeVisible()

  // El Inicio refleja la venta este mes.
  await page.getByRole('link', { name: 'Inicio', exact: true }).click()
  await expect(page.getByTestId('dashboard-sales-amount')).toHaveText('$12,500.00')
  await expect(page.getByTestId('dashboard-sales-count')).toContainText('1 oportunidad ganada')
  await expect(page.getByTestId('dashboard-won')).toHaveText('1')
  await expect(page.getByTestId('dashboard-lost')).toHaveText('0')
  await expect(page.getByTestId('dashboard-close-rate')).toHaveText(/^100\s?%$/)
  await expect(value(page, 'dashboard-active')).toHaveText('1')
  await expect(value(page, 'dashboard-contacts')).toHaveText('1')
  // Primera venta: los pasos para empezar ya no se muestran.
  await expect(page.getByTestId('dashboard-getting-started')).toHaveCount(0)
  // La actividad reciente muestra el cierre.
  await expect(
    page.getByTestId('dashboard-activity-item').filter({ hasText: sale }).first(),
  ).toContainText('Ganó la venta (Ganado)')

  // Mes pasado: la venta de hoy no aparece ahí; últimos 90 días, sí.
  await page.getByRole('link', { name: 'Mes pasado' }).click()
  await expect(page).toHaveURL(/\?periodo=mes-pasado$/)
  await expect(page.getByTestId('dashboard-sales-amount')).toHaveText('$0.00')
  await expect(page.getByTestId('dashboard-close-rate')).toHaveText('Sin cierres')
  await page.getByRole('link', { name: 'Últimos 90 días' }).click()
  await expect(page.getByTestId('dashboard-sales-amount')).toHaveText('$12,500.00')
})
