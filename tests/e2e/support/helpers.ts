import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test'

const MAILPIT_URL = 'http://127.0.0.1:54324'

// Usuarios de supabase/seed.sql (solo local).
export const SEED_PASSWORD = 'CierreFlow-Demo-2026'
export const ORG_ID_IN_URL = /\/app\/([0-9a-f-]{36})$/

/** Correo único por prueba, claramente de prueba. */
export function uniqueEmail(prefix: string): string {
  return `e2e.${prefix}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`
}

type MailpitSearch = { messages: { ID: string; Subject: string }[] }
type MailpitMessage = { HTML: string }

/** Espera el correo en Mailpit y devuelve el primer enlace (el botón del correo). */
export async function waitForEmailLink(
  request: APIRequestContext,
  to: string,
  subject: string,
): Promise<string> {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    const search = await request.get(`${MAILPIT_URL}/api/v1/search`, {
      params: { query: `to:"${to}"` },
    })
    const { messages } = (await search.json()) as MailpitSearch
    const message = messages.find((item) => item.Subject.includes(subject))
    if (message) {
      const detail = (await (
        await request.get(`${MAILPIT_URL}/api/v1/message/${message.ID}`)
      ).json()) as MailpitMessage
      const href = /href="([^"]+)"/.exec(detail.HTML)?.[1]
      if (href) return href.replaceAll('&amp;', '&')
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  throw new Error(`No llegó a Mailpit el correo "${subject}" para ${to}`)
}

/** Registro por la interfaz. Deja la página en "Revisa tu correo". */
export async function signUp(
  page: Page,
  { name, email, password }: { name: string; email: string; password: string },
) {
  await page.goto('/registro')
  await page.getByLabel('Tu nombre').fill(name)
  await page.getByLabel('Correo').fill(email)
  await page.getByLabel('Contraseña', { exact: true }).fill(password)
  await page.getByLabel('Confirma tu contraseña').fill(password)
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(page.getByRole('heading', { name: 'Revisa tu correo' })).toBeVisible()
}

/**
 * Pantalla de aceptación de los Términos y condiciones (cuentas nuevas creadas por la interfaz): marca la casilla,
 * acepta y espera a que se muestre la app.
 */
export async function acceptTerms(page: Page) {
  const gate = page.getByRole('button', { name: 'Aceptar y continuar' })
  await expect(gate).toBeVisible()
  await page.getByRole('checkbox', { name: /Leí y acepto los Términos y condiciones/ }).check()
  await gate.click()
  await expect(gate).toHaveCount(0)
}

/** Presiona Tab (solo el teclado) hasta que `target` tenga el foco; falla si no llega en `max` pulsaciones. */
export async function tabUntilFocused(page: Page, target: Locator, max = 40) {
  const isFocused = () =>
    expect(target)
      .toBeFocused({ timeout: 100 })
      .then(
        () => true,
        () => false,
      )
  for (let presses = 0; presses < max; presses += 1) {
    if (await isFocused()) return
    await page.keyboard.press('Tab')
  }
  await expect(target).toBeFocused({ timeout: 100 })
}

/** Inicio de sesión por la interfaz; espera a llegar a un negocio o a "Crear tu negocio". */
export async function signIn(page: Page, email: string, password = SEED_PASSWORD) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(email)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()
  await page.waitForURL(/\/app\/(nuevo|[0-9a-f-]{36})$/)
}

export function organizationIdFrom(page: Page): string {
  const id = ORG_ID_IN_URL.exec(new URL(page.url()).pathname)?.[1]
  if (!id) throw new Error(`La URL no tiene un id de negocio: ${page.url()}`)
  return id
}

/**
 * Término de búsqueda de las listas: va en el estado de la entrada del historial (React Router lo guarda en
 * `history.state.usr`), no en la URL (src/hooks/use-list-params.ts, SECURITY.md §8 S9-4).
 */
export function searchInHistory(page: Page): Promise<string> {
  return page.evaluate(() => {
    // Sin tipos del DOM en las pruebas: se accede a history con un tipo mínimo.
    const { history } = globalThis as unknown as { history: { state: unknown } }
    const state = history.state as { usr?: { q?: unknown } } | null
    return typeof state?.usr?.q === 'string' ? state.usr.q : ''
  })
}
