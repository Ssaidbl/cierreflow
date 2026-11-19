import type { Page } from '@playwright/test'

import { expectAccessible } from './support/axe'
import { expect, test } from './support/fixtures'
import { signIn } from './support/helpers'
import { localSql } from './support/local-db'

// Plan Fundador (2026-11-19): CierreFlow asigna el plan con `pnpm admin:set-plan` (aquí, la misma función
// private.admin_set_plan como postgres). "Plan y uso" muestra precio, "pagado hasta" y a quién escribir; con el
// pago vencido, el propietario y los administradores ven un aviso que no bloquea nada. Un member no lo ve.

const CONTACT = 'cierreflow.contacto@gmail.com'
const longDay = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'UTC' })
/** "19 de diciembre de 2026": un día de calendario, sin cambio de zona. */
const spanish = (day: string) => longDay.format(new Date(`${day}T00:00:00Z`))

/** Abre el Inicio y espera a que cargue el tablero (para que el aviso, si existe, ya se haya pedido). */
async function openHome(page: Page, organizationId: string) {
  await page.goto(`/app/${organizationId}`)
  await expect(page.getByTestId('dashboard-period-range')).toBeVisible()
}

test('Plan Fundador: precio y "pagado hasta"; con el pago vencido avisa a owner y admin, no al member', async ({
  page,
  browser,
  tenant,
}) => {
  const organizationId = tenant.organizationId
  const org = `'${organizationId}'`
  const today = localSql(`select (now() at time zone 'America/Mexico_City')::date::text`)
  const paidUntil = localSql(`select ((now() at time zone 'America/Mexico_City')::date + 30)::text`)
  localSql(
    `select private.admin_set_plan(${org}, 'fundador', '${paidUntil}', 'Transferencia folio E2E')`,
  )

  // ── El owner ve su plan ──
  await page.setViewportSize({ width: 1280, height: 800 })
  await signIn(page, tenant.owner.email)
  await page.goto(`/app/${organizationId}/configuracion/plan`)
  const heading = page.getByRole('heading', { name: 'Plan actual: Fundador' })
  await expect(heading).toBeVisible()
  await expect(page.getByTestId('plan-status')).toHaveText('Activo')
  const price = page.getByTestId('plan-price')
  await expect(price).toContainText('$699.00 MXN al mes, más IVA.')
  await expect(price).toContainText(
    `Precio fijo durante 12 meses desde tu alta (${spanish(today)}); después, $799.00 MXN al mes, más IVA.`,
  )
  await expect(price).toContainText('Puesta en marcha: $990.00 MXN (pago único, más IVA).')
  await expect(page.getByText(`Pagado hasta: ${spanish(paidUntil)}`)).toBeVisible()
  await expect(page.getByText('Para pagos o cambios de plan escríbenos a')).toBeVisible()
  await expect(page.getByRole('link', { name: CONTACT })).toHaveAttribute(
    'href',
    `mailto:${CONTACT}`,
  )
  await expect(page.getByText('Próximamente')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Cambiar plan' })).toHaveCount(0)
  await expect(page.getByTestId('plan-billing-alert')).toHaveCount(0)
  // Los medidores de uso siguen igual.
  await expect(page.getByRole('meter', { name: 'Personas en el equipo' })).toHaveAttribute(
    'aria-valuemax',
    '3',
  )
  await expectAccessible(page, 'Plan y uso (Fundador), 1280×800')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(heading).toBeVisible()
  await expectAccessible(page, 'Plan y uso (Fundador), 390×844')
  await page.setViewportSize({ width: 1280, height: 800 })

  // Al corriente: sin aviso en el Inicio.
  await openHome(page, organizationId)
  await expect(page.getByTestId('billing-notice')).toHaveCount(0)

  // ── El pago vence ──
  localSql(
    `update public.organization_subscriptions set paid_until = current_date - 3 where organization_id = ${org}`,
  )
  const overdue = localSql(
    `select paid_until::text from public.organization_subscriptions where organization_id = ${org}`,
  )
  const notice = `Tu plan venció el ${spanish(overdue)}. Para renovarlo y seguir sin interrupciones, escríbenos a ${CONTACT}.`

  await openHome(page, organizationId)
  const ownerNotice = page.getByTestId('billing-notice')
  await expect(ownerNotice).toContainText(notice)
  await expect(ownerNotice.getByRole('link', { name: CONTACT })).toHaveAttribute(
    'href',
    `mailto:${CONTACT}`,
  )
  // No bloquea: el Inicio sigue ahí y el aviso lleva a "Plan y uso", que lo explica (y no lo repite arriba).
  await expect(page.getByRole('link', { name: 'Contactos', exact: true })).toBeVisible()
  await ownerNotice.getByRole('link', { name: 'Ver Plan y uso' }).click()
  await expect(page).toHaveURL(new RegExp(`/app/${organizationId}/configuracion/plan$`))
  await expect(page.getByTestId('plan-status')).toHaveText('Pago vencido')
  await expect(page.getByTestId('plan-billing-alert')).toHaveText(notice)
  await expect(page.getByTestId('billing-notice')).toHaveCount(0)
  await expectAccessible(page, 'Plan y uso (pago vencido), 1280×800')

  // La bitácora lo registra con autor "CierreFlow".
  await page.goto(`/app/${organizationId}/configuracion/bitacora`)
  const assigned = page
    .getByTestId('audit-entry')
    .filter({ hasText: `Asignó el plan Fundador (pagado hasta el ${spanish(paidUntil)})` })
  await expect(assigned).toBeVisible()
  await expect(assigned).toContainText('CierreFlow')
  // El cambio de fecha hecho a mano (como en el Editor de SQL) se lee completo.
  await expect(
    page
      .getByTestId('audit-entry')
      .filter({ hasText: `Cambió la fecha de pago: pagado hasta el ${spanish(overdue)}` }),
  ).toBeVisible()

  // ── El admin también ve el aviso ──
  const adminContext = await browser.newContext()
  try {
    const adminPage = await adminContext.newPage()
    await signIn(adminPage, tenant.admin.email)
    await openHome(adminPage, organizationId)
    await expect(adminPage.getByTestId('billing-notice')).toContainText(notice)
  } finally {
    await adminContext.close()
  }

  // ── El member no lo ve, ni se le consulta la suscripción ──
  const memberContext = await browser.newContext()
  try {
    const memberPage = await memberContext.newPage()
    const subscriptionRequests: string[] = []
    memberPage.on('request', (request) => {
      if (request.url().includes('/rest/v1/organization_subscriptions')) {
        subscriptionRequests.push(request.url())
      }
    })
    await signIn(memberPage, tenant.member.email)
    await openHome(memberPage, organizationId)
    await expect(memberPage.getByTestId('dashboard-period-range')).toBeVisible()
    await expect(memberPage.getByTestId('billing-notice')).toHaveCount(0)
    expect(subscriptionRequests).toEqual([])
  } finally {
    await memberContext.close()
  }
})
