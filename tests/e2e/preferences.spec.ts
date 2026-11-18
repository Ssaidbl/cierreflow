import { readFileSync } from 'node:fs'

import { expect, test } from './support/fixtures'
import { signIn } from './support/helpers'
import { localSql } from './support/local-db'

// Configuración → Preferencias (auditoría de cumplimiento, 2026-11-18): la zona horaria del negocio y los días
// para proponer el próximo seguimiento. La zona no es de adorno: cambia el Inicio y cómo se capturan las fechas.

function localEnv(name: string): string {
  const line = readFileSync('.env.local', 'utf8')
    .split('\n')
    .find((item) => item.startsWith(`${name}=`))
  if (!line) throw new Error(`Falta ${name} en .env.local (pnpm env:local)`)
  return line.slice(name.length + 1).trim()
}

const literal = (value: string) => `'${value.replaceAll("'", "''")}'`

/** "2026-11-23T10:00": dentro de `days` días a las 10:00 en la zona dada (como lo propone la app). */
function inDaysAt10(days: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  const day = new Date(Date.UTC(get('year'), get('month') - 1, get('day') + days))
  return `${day.toISOString().slice(0, 10)}T10:00`
}

test('el owner cambia la zona y los días; el Inicio y las fechas usan la zona nueva', async ({
  page,
  tenant,
}) => {
  await signIn(page, tenant.owner.email)
  await page.goto(`/app/${tenant.organizationId}`)
  await expect(page.getByTestId('dashboard-period-range')).toContainText(
    'hora de la Ciudad de México',
  )

  await page.getByRole('link', { name: 'Configuración', exact: true }).click()
  await page.getByRole('link', { name: 'Preferencias' }).click()
  await expect(page.getByRole('heading', { name: 'Preferencias', exact: true })).toBeVisible()
  await expect(page.getByText('Español (México)')).toBeVisible()
  await expect(page.getByText('Peso mexicano (MXN)')).toBeVisible()

  // Validación en línea.
  const days = page.getByLabel('Días para proponer el próximo seguimiento')
  await days.fill('400')
  await page.getByRole('button', { name: 'Guardar preferencias' }).click()
  await expect(page.getByText('El máximo es 365 días.')).toBeVisible()

  await days.fill('5')
  await page.getByRole('combobox', { name: 'Zona horaria del negocio' }).click()
  await page.getByRole('option', { name: 'Noroeste: Baja California' }).click()
  await page.getByRole('button', { name: 'Guardar preferencias' }).click()
  await expect(page.getByText('Guardamos las preferencias.')).toBeVisible()

  // Persiste en la base y al recargar.
  expect(
    localSql(
      `select timezone || ' ' || follow_up_default_days from public.organization_settings where organization_id = ${literal(tenant.organizationId)};`,
    ),
  ).toBe('America/Tijuana 5')
  await page.reload()
  await expect(page.getByRole('combobox', { name: 'Zona horaria del negocio' })).toContainText(
    'Noroeste: Baja California',
  )
  await expect(days).toHaveValue('5')

  // El Inicio corta y muestra los periodos en la zona del negocio.
  await page.goto(`/app/${tenant.organizationId}`)
  await expect(page.getByTestId('dashboard-period-range')).toContainText('hora de Tijuana')

  // "Nueva oportunidad" propone el seguimiento dentro de 5 días a las 10:00 de Tijuana.
  await page.goto(`/app/${tenant.organizationId}/oportunidades/nueva`)
  await expect(page.getByLabel('Próximo seguimiento (opcional)')).toHaveValue(
    inDaysAt10(5, 'America/Tijuana'),
  )

  // Una tarea que vence el 1 de diciembre a las 10:00 se guarda como las 10:00 de Tijuana (UTC−8).
  const title = `Tarea zona ${Date.now().toString(36)}`
  await page.goto(`/app/${tenant.organizationId}/tareas`)
  await page.getByRole('button', { name: 'Nueva tarea' }).click()
  const sheet = page.getByRole('dialog', { name: 'Nueva tarea' })
  await sheet.getByLabel('¿Qué hay que hacer?').fill(title)
  await sheet.getByLabel('Vence (opcional)').fill('2026-12-01T10:00')
  await sheet.getByRole('button', { name: 'Crear tarea' }).click()
  await expect(page.getByText(`Creamos la tarea "${title}".`)).toBeVisible()
  expect(
    localSql(
      `select to_char(due_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') from public.tasks where title = ${literal(title)};`,
    ),
  ).toBe('2026-12-01 18:00')
})

test('un member no entra a Preferencias ni puede cambiarlas por la API', async ({
  page,
  tenant,
}) => {
  await signIn(page, tenant.member.email)
  await page.goto(`/app/${tenant.organizationId}/configuracion/preferencias`)
  await expect(
    page.getByRole('heading', { name: 'Solo para el propietario y los administradores' }),
  ).toBeVisible()

  // Con su sesión real, un PATCH directo no cambia nada (la RLS no le deja la fila).
  const response = await page.evaluate(
    async ({ url, key, orgId }) => {
      const storageKey = Object.keys(localStorage).find((item) => /^sb-.+-auth-token$/.test(item))
      const session = JSON.parse(localStorage.getItem(storageKey ?? '') ?? '{}') as {
        access_token?: string
      }
      const result = await fetch(
        `${url}/rest/v1/organization_settings?organization_id=eq.${orgId}`,
        {
          method: 'PATCH',
          headers: {
            apikey: key,
            Authorization: `Bearer ${session.access_token ?? ''}`,
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: JSON.stringify({ timezone: 'America/Cancun' }),
        },
      )
      return { status: result.status, body: await result.text() }
    },
    {
      url: localEnv('VITE_SUPABASE_URL'),
      key: localEnv('VITE_SUPABASE_PUBLISHABLE_KEY'),
      orgId: tenant.organizationId,
    },
  )
  expect(response).toEqual({ status: 200, body: '[]' })
  expect(
    localSql(
      `select timezone from public.organization_settings where organization_id = ${literal(tenant.organizationId)};`,
    ),
  ).toBe('America/Mexico_City')
})

test('en el celular, Preferencias no se desborda', async ({ page, tenant }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, tenant.owner.email)
  await page.goto(`/app/${tenant.organizationId}/configuracion/preferencias`)
  const zone = page.getByRole('combobox', { name: 'Zona horaria del negocio' })
  await expect(zone).toBeVisible()
  await expect
    .poll(() => page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth'))
    .toBe(0)
  await zone.click()
  await page.getByRole('option', { name: /Frontera noreste/ }).click()
  await expect
    .poll(() => page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth'))
    .toBe(0)
  if (process.env.E2E_SCREENSHOTS) {
    await page.screenshot({
      path: `${process.env.E2E_SCREENSHOTS}/preferencias-390.png`,
      fullPage: true,
    })
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.screenshot({
      path: `${process.env.E2E_SCREENSHOTS}/preferencias-1280.png`,
      fullPage: true,
    })
  }
})
