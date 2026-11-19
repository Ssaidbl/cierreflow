import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'

import { expect, test, type Browser, type Page } from '@playwright/test'

import { signIn, uniqueEmail } from '../e2e/support/helpers'
import { createConfirmedUser, createTenant, deleteUser, localSql } from '../e2e/support/local-db'

// Capturas de lo que se agregó para cobrar a los primeros clientes (Plan Fundador): Términos y condiciones, la
// pantalla de aceptación, "Plan y uso", el aviso de pago vencido y "Exportar datos", en escritorio (1280 px) y
// celular (390 px). Negocios y cuentas de prueba que se borran al final. Las de revisión van a
// test-results/revision-pantallas/fundador/; algunas se copian a docs/guia-usuario/. `pnpm docs:screenshots`.

const REVIEW = 'test-results/revision-pantallas/fundador'
const GUIDE = 'docs/guia-usuario'
const BUSINESS = 'Hojalatería y Pintura Demo (prueba)'

type Size = { label: 'escritorio' | 'celular'; width: number; height: number; scale: number }
const SIZES: Size[] = [
  { label: 'escritorio', width: 1280, height: 800, scale: 1 },
  { label: 'celular', width: 390, height: 844, scale: 2 },
]

async function newContext(browser: Browser, size: Size) {
  return browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.scale,
    isMobile: size.label === 'celular',
    hasTouch: size.label === 'celular',
    locale: 'es-MX',
    timezoneId: 'America/Mexico_City',
  })
}

async function shot(
  page: Page,
  size: Size,
  name: string,
  { fullPage = false, guideName }: { fullPage?: boolean; guideName?: string } = {},
) {
  mkdirSync(REVIEW, { recursive: true })
  await page.waitForLoadState('networkidle')
  await expect
    .poll(() =>
      page.evaluate<number>(
        "document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity).length",
      ),
    )
    .toBe(0)
  const path = `${REVIEW}/${name}-${size.width}.png`
  await page.screenshot({ path, fullPage, animations: 'disabled', caret: 'hide' })
  if (guideName) copyFileSync(path, `${GUIDE}/${guideName}.png`)
}

/** Cierra el aviso flotante de seguimientos pendientes (aparece al entrar) para que no tape la pantalla. */
async function dismissFollowUpToast(page: Page) {
  await expect
    .poll(() =>
      page.evaluate<number>(
        "Object.keys(sessionStorage).filter((k) => k.startsWith('cierreflow.followUpsNotified')).length",
      ),
    )
    .toBeGreaterThan(0)
  await page.keyboard.press('Escape')
}

for (const size of SIZES) {
  test(`cobro a los primeros clientes (${size.label})`, async ({ browser }) => {
    test.setTimeout(240_000)
    const context = await newContext(browser, size)
    const page = await context.newPage()
    const desktop = size.label === 'escritorio'

    // ── Términos y condiciones (pública) ──
    await page.goto('/terminos')
    await expect(
      page.getByRole('heading', { level: 1, name: 'Términos y condiciones' }),
    ).toBeVisible()
    await shot(page, size, '01-terminos')
    await shot(page, size, '01-terminos-completa', { fullPage: true })
    if (desktop) {
      // El texto completo, tal como lo ve la persona, para revisarlo.
      mkdirSync(REVIEW, { recursive: true })
      writeFileSync(`${REVIEW}/terminos.txt`, await page.locator('main').innerText())
    }

    // ── Pantalla de aceptación (cuenta nueva que no ha aceptado) ──
    const email = uniqueEmail('terminos')
    const userId = createConfirmedUser(email, 'Prueba1234', 'Rosa Demo', { acceptTerms: false })
    try {
      await page.goto('/login')
      await page.getByLabel('Correo').fill(email)
      await page.getByLabel('Contraseña').fill('Prueba1234')
      await page.getByRole('button', { name: 'Iniciar sesión' }).click()
      const accept = page.getByRole('button', { name: 'Aceptar y continuar' })
      await expect(accept).toBeVisible()
      await shot(page, size, '02-aceptar-terminos', {
        guideName: desktop ? '22-aceptar-terminos' : undefined,
      })
      await accept.click()
      await expect(page.getByText('Marca la casilla para continuar.')).toBeVisible()
      await accept.scrollIntoViewIfNeeded()
      await shot(page, size, '03-aceptar-terminos-sin-casilla')
      await page.getByRole('checkbox', { name: /Leí y acepto los Términos y condiciones/ }).check()
      await accept.click()
      await expect(page.getByRole('heading', { name: 'Crea tu negocio' })).toBeVisible()
    } finally {
      deleteUser(userId)
      // Sesión limpia para la segunda parte (la de la cuenta borrada seguiría en el navegador).
      await context.close()
    }

    // ── Plan Fundador en un negocio de prueba ──
    const tenant = createTenant()
    const ownerContext = await newContext(browser, size)
    const ownerPage = await ownerContext.newPage()
    try {
      localSql(
        `update public.organizations set name = '${BUSINESS}' where id = '${tenant.organizationId}';`,
      )
      localSql(
        `select private.admin_set_plan('${tenant.organizationId}', 'fundador',
           ((now() at time zone 'America/Mexico_City')::date + 30), 'Transferencia folio 1234');`,
      )
      const base = `/app/${tenant.organizationId}`
      await signIn(ownerPage, tenant.owner.email)
      await dismissFollowUpToast(ownerPage)

      await ownerPage.goto(`${base}/configuracion/plan`)
      await expect(ownerPage.getByText('Fundador').first()).toBeVisible()
      await shot(ownerPage, size, '04-plan-y-uso', {
        guideName: desktop ? '23-plan-y-uso' : undefined,
      })
      await shot(ownerPage, size, '04-plan-y-uso-completa', { fullPage: true })

      // ── Exportar datos ──
      await ownerPage.goto(`${base}/configuracion/exportar`)
      await expect(ownerPage.getByRole('heading', { name: 'Exportar datos' }).first()).toBeVisible()
      await shot(ownerPage, size, '05-exportar-datos', {
        guideName: desktop ? '24-exportar-datos' : undefined,
      })
      await shot(ownerPage, size, '05-exportar-datos-completa', { fullPage: true })
      const download = ownerPage.waitForEvent('download')
      await ownerPage.getByRole('button', { name: 'Descargar Excel (.xlsx)' }).click()
      await download
      await expect(ownerPage.getByText(/^Listo: descargaste/)).toBeVisible()
      await shot(ownerPage, size, '06-exportar-listo')

      // ── Pago vencido: aviso para Owner y Admin, sin bloquear ──
      localSql(
        `update public.organization_subscriptions
           set paid_until = (now() at time zone 'America/Mexico_City')::date - 3
         where organization_id = '${tenant.organizationId}';`,
      )
      await ownerPage.goto(base)
      await expect(ownerPage.getByText(/venció/).first()).toBeVisible()
      await shot(ownerPage, size, '07-aviso-pago-vencido', {
        guideName: desktop ? '25-aviso-pago-vencido' : undefined,
      })
      await ownerPage.goto(`${base}/configuracion/plan`)
      await expect(ownerPage.getByText(/venció/).first()).toBeVisible()
      await shot(ownerPage, size, '08-plan-pago-vencido')

      // ── Bitácora con la asignación del plan y la exportación ──
      await ownerPage.goto(`${base}/configuracion/bitacora`)
      await expect(ownerPage.getByText(/Exportó datos a Excel/).first()).toBeVisible()
      await shot(ownerPage, size, '09-bitacora')
    } finally {
      tenant.cleanup()
      await ownerContext.close()
    }

    // ── Dueña que no acepta: puede llevarse sus datos sin aceptar ──
    const pending = createTenant({ acceptTerms: false })
    const pendingContext = await newContext(browser, size)
    const pendingPage = await pendingContext.newPage()
    try {
      localSql(
        `update public.organizations set name = '${BUSINESS}' where id = '${pending.organizationId}';`,
      )
      await pendingPage.goto('/login')
      await pendingPage.getByLabel('Correo').fill(pending.owner.email)
      await pendingPage.getByLabel('Contraseña').fill('CierreFlow-Demo-2026')
      await pendingPage.getByRole('button', { name: 'Iniciar sesión' }).click()
      const link = pendingPage.getByRole('link', { name: `Descargar los datos de ${BUSINESS}` })
      await expect(link).toBeVisible()
      await link.scrollIntoViewIfNeeded()
      await shot(pendingPage, size, '10-no-estoy-de-acuerdo')
      await link.click()
      await expect(
        pendingPage.getByRole('button', { name: 'Descargar Excel (.xlsx)' }),
      ).toBeVisible()
      await shot(pendingPage, size, '11-exportar-sin-aceptar', { fullPage: true })
    } finally {
      pending.cleanup()
      await pendingContext.close()
    }
  })
}
