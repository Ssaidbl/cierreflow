import { copyFileSync, mkdirSync } from 'node:fs'

import { expect, test, type Browser, type Page } from '@playwright/test'

import { ORG_ID_IN_URL, signIn, uniqueEmail } from '../e2e/support/helpers'
import { createConfirmedUser, createTenant, deleteUser, localSql } from '../e2e/support/local-db'

// Capturas de las pantallas de la preparación del piloto (WhatsApp, mensajes, importación, agregar rápido y
// plantillas por giro), en escritorio (1280 px) y celular (390 px), con negocios de prueba que se borran al
// final. Las de revisión van a test-results/revision-pantallas/; algunas se copian a docs/guia-usuario/ para la
// guía. `pnpm docs:screenshots`.

const REVIEW = 'test-results/revision-pantallas'
const GUIDE = 'docs/guia-usuario'
const BUSINESS = 'Taller Demo (datos de prueba)'
const sqlText = (value: string) => `'${value.replaceAll("'", "''")}'`

type Size = { label: 'escritorio' | 'celular'; width: number; height: number; scale: number }
const SIZES: Size[] = [
  { label: 'escritorio', width: 1280, height: 800, scale: 1 },
  { label: 'celular', width: 390, height: 844, scale: 2 },
]

async function newContext(browser: Browser, size: Size) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.scale,
    isMobile: size.label === 'celular',
    hasTouch: size.label === 'celular',
    locale: 'es-MX',
    timezoneId: 'America/Mexico_City',
  })
  // Nada sale hacia WhatsApp: la pestaña que se abre recibe una página local.
  await context.route('https://wa.me/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<p>WhatsApp (simulado en la prueba)</p>',
    }),
  )
  return context
}

async function shot(page: Page, size: Size, name: string, guideName?: string) {
  mkdirSync(REVIEW, { recursive: true })
  await page.waitForLoadState('networkidle')
  // Que terminen las animaciones de entrada de paneles y avisos.
  await expect
    .poll(() =>
      page.evaluate<number>(
        "document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity).length",
      ),
    )
    .toBe(0)
  const path = `${REVIEW}/${name}-${size.width}.png`
  await page.screenshot({ path, animations: 'disabled', caret: 'hide' })
  if (guideName) copyFileSync(path, `${GUIDE}/${guideName}.png`)
}

/** Espera a que el aviso flotante de seguimientos se haya mostrado una vez (lo pone la pantalla de Inicio). */
async function signInQuiet(page: Page, email: string) {
  await signIn(page, email)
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
  test(`pantallas nuevas (${size.label})`, async ({ browser }) => {
    test.setTimeout(240_000)
    const tenant = createTenant()
    localSql(
      `update public.organizations set name = '${BUSINESS}' where id = '${tenant.organizationId}';`,
    )
    const base = `/app/${tenant.organizationId}`
    const guide = (name: string) => (size.label === 'escritorio' ? name : undefined)
    const phoneGuide = (name: string) => (size.label === 'celular' ? name : undefined)
    try {
      const context = await newContext(browser, size)
      const page = await context.newPage()
      await signInQuiet(page, tenant.owner.email)

      // ── WhatsApp desde una oportunidad ──
      const leadId = localSql(
        `select id from public.leads where organization_id = '${tenant.organizationId}' and title = 'Mantenimiento de flotilla (demo)';`,
      )
      await page.goto(`${base}/oportunidades/${leadId}`)
      await page.getByRole('button', { name: 'Enviar WhatsApp', exact: true }).click()
      const compose = page.getByRole('dialog', { name: 'Enviar WhatsApp a Lucía' })
      await expect(compose).toBeVisible()
      await compose.getByLabel('Plantilla', { exact: true }).click()
      await page.getByRole('option', { name: 'Seguimiento de cotización', exact: true }).click()
      await expect(compose.getByLabel('Mensaje', { exact: true })).toHaveValue(
        /Mantenimiento de flotilla/,
      )
      await shot(page, size, '01-whatsapp-componer', guide('12-whatsapp-componer'))

      const popup = page.waitForEvent('popup')
      await compose.getByRole('link', { name: /^Abrir WhatsApp/ }).click()
      await (await popup).close()
      const confirm = page.getByRole('dialog', { name: '¿Enviaste el mensaje?' })
      await expect(confirm).toBeVisible()
      await shot(page, size, '02-whatsapp-confirmar', phoneGuide('13-whatsapp-confirmar'))
      await confirm.getByRole('button', { name: 'Sí, lo envié' }).click()
      const followUp = page.getByRole('dialog', { name: 'Próximo seguimiento' })
      await expect(followUp).toBeVisible()
      await shot(page, size, '03-whatsapp-seguimiento')
      await followUp.getByRole('button', { name: 'En 2 días' }).click()
      await expect(followUp).toBeHidden()
      const history = page.getByRole('list', { name: 'Registros del historial' })
      await expect(history.getByText('Mensaje de WhatsApp').first()).toBeVisible()
      // El historial queda arriba de la pantalla, con el registro de WhatsApp a la vista.
      await page.evaluate(
        "document.querySelector('[aria-label=\"Registros del historial\"]')?.scrollIntoView({ block: 'start' })",
      )
      await shot(page, size, '04-historial-whatsapp', guide('14-historial-whatsapp'))

      // Botón en el tablero y en Seguimientos.
      await page.goto(`${base}/oportunidades`)
      await expect(page.getByText('Afinación mayor (demo)').first()).toBeVisible()
      await shot(page, size, '05-tablero-con-whatsapp')
      await page.goto(`${base}/seguimientos`)
      await expect(page.getByRole('heading', { level: 1, name: /Seguimientos/ })).toBeVisible()
      await shot(page, size, '06-seguimientos-con-whatsapp')

      // ── Configuración → Mensajes ──
      await page.goto(`${base}/configuracion/mensajes`)
      await expect(page.getByRole('button', { name: 'Nueva plantilla' })).toBeVisible()
      await shot(page, size, '07-configuracion-mensajes', guide('15-configuracion-mensajes'))
      await page.getByRole('button', { name: 'Nueva plantilla' }).click()
      const sheet = page.getByRole('dialog')
      await sheet.getByLabel('Nombre', { exact: true }).fill('Confirmar visita')
      await sheet.getByLabel('Mensaje', { exact: true }).fill('Hola ')
      await sheet.getByRole('button', { name: 'Insertar {nombre}' }).click()
      await sheet.getByLabel('Mensaje', { exact: true }).press('End')
      await sheet
        .getByLabel('Mensaje', { exact: true })
        .pressSequentially(', ¿te parece bien venir mañana a las 10?')
      await shot(page, size, '08-mensajes-nueva-plantilla')
      await sheet.getByRole('button', { name: 'Cancelar' }).click()

      // ── Importar contactos ──
      await page.goto(`${base}/contactos`)
      await page.getByRole('link', { name: 'Importar', exact: true }).click()
      await expect(page.getByRole('heading', { level: 2, name: 'Sube tu archivo' })).toBeVisible()
      await shot(page, size, '09-importar-subir', guide('16-importar-subir'))
      const csv = [
        'Nombre,Apellidos,Correo,Teléfono,Origen',
        'Ana,Demo Importada,ana.importada@example.com,55 1111 0091,Recomendación',
        'Beto,Demo Importado,beto.importado@example.com,,',
        'Lucía,Repetida,LUCIA.DEMO@example.com,,',
        'Ana bis,,ana.importada@example.com,,',
        ',Sin nombre,sin.nombre@example.com,,',
        'Carla,Demo,correo-invalido,,',
      ].join('\r\n')
      await page.getByLabel('Archivo de Excel (.xlsx) o CSV').setInputFiles({
        name: 'clientes-de-prueba.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(`\uFEFF${csv}\r\n`, 'utf8'),
      })
      await expect(
        page.getByRole('heading', { level: 2, name: 'Relaciona las columnas' }),
      ).toBeVisible()
      await shot(page, size, '10-importar-columnas')
      await page.getByRole('button', { name: 'Revisar filas' }).click()
      await expect(
        page.getByRole('heading', { level: 2, name: 'Revisa antes de importar' }),
      ).toBeVisible()
      await shot(page, size, '11-importar-revision', guide('17-importar-revision'))
      await page.getByRole('button', { name: 'Importar 2 contactos' }).click()
      await expect(page.getByRole('heading', { level: 2, name: 'Resultado' })).toBeVisible()
      await shot(page, size, '12-importar-resultado', guide('18-importar-resultado'))

      // ── Agregar rápido ──
      await page.goto(`${base}/contactos`)
      await page.getByRole('button', { name: 'Agregar rápido' }).click()
      const quick = page.getByRole('dialog', { name: 'Agregar rápido' })
      await quick.getByLabel('Nombre', { exact: true }).fill('Ramón Demo Pérez')
      await quick.getByLabel('Teléfono', { exact: true }).fill('55 2222 0101')
      await quick.getByLabel('¿Qué le interesa?').fill('Cambio de balatas')
      await quick.getByLabel('Valor estimado (opcional)').fill('1,800')
      await quick.getByLabel('Valor estimado (opcional)').blur()
      await shot(page, size, '13-agregar-rapido', phoneGuide('19-agregar-rapido-celular'))
      await quick.getByRole('button', { name: 'Cancelar' }).click()

      // ── Plantilla del giro en el embudo (este negocio tiene oportunidades en etapas que se quitarían) ──
      localSql(
        `update public.organizations set sector = 'barbershop' where id = '${tenant.organizationId}';`,
      )
      await page.goto(`${base}/configuracion/embudo`)
      await page
        .getByTestId('sector-template-card')
        .getByRole('button', { name: 'Aplicar plantilla de mi giro' })
        .click()
      await expect(page.getByRole('alertdialog')).toBeVisible()
      await shot(page, size, '14-plantilla-giro-bloqueada')
      await context.close()
    } finally {
      tenant.cleanup()
    }
  })

  test(`crear negocio con giro y aplicar plantilla (${size.label})`, async ({ browser }) => {
    test.setTimeout(120_000)
    const email = uniqueEmail(`giro-${size.label}`)
    const userId = createConfirmedUser(email, 'Prueba1234', 'Rosa Demo')
    try {
      const context = await newContext(browser, size)
      const page = await context.newPage()
      await signIn(page, email, 'Prueba1234')
      await page.getByLabel('Nombre del negocio').fill('Taller Rosa (datos de prueba)')
      await page.getByRole('combobox', { name: 'Giro del negocio' }).click()
      await page.getByRole('option', { name: 'Taller automotriz' }).click()
      await shot(page, size, '15-crear-negocio-giro', guide2(size, '20-crear-negocio-giro'))
      await page.getByRole('button', { name: 'Crear mi negocio' }).click()
      await page.waitForURL(ORG_ID_IN_URL)
      const org = ORG_ID_IN_URL.exec(new URL(page.url()).pathname)?.[1] ?? ''
      await page.goto(`/app/${org}/configuracion/embudo`)
      await expect(page.getByTestId('pipeline-stage-name').first()).toBeVisible()
      await shot(page, size, '16-embudo-taller')
      // Cambia a Barbería y revisa la vista previa (sin oportunidades: se puede aplicar).
      localSql(`update public.organizations set sector = 'barbershop' where id = ${sqlText(org)};`)
      await page.reload()
      await page
        .getByTestId('sector-template-card')
        .getByRole('button', { name: 'Aplicar plantilla de mi giro' })
        .click()
      await expect(page.getByRole('alertdialog')).toBeVisible()
      await shot(page, size, '17-plantilla-giro-vista-previa', guide2(size, '21-plantilla-giro'))
      await context.close()
    } finally {
      deleteUser(userId)
    }
  })
}

function guide2(size: Size, name: string) {
  return size.label === 'escritorio' ? name : undefined
}
