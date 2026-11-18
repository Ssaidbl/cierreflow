import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

import { expect, test, type APIRequestContext } from '@playwright/test'

import {
  organizationIdFrom,
  SEED_PASSWORD,
  signIn,
  uniqueEmail,
  waitForEmailLink,
} from './support/helpers'
import { ageSessions, createConfirmedUser, deleteUser } from './support/local-db'

// Revisión de seguridad (2026-11-17). Cada prueba afirma el comportamiento SEGURO:
// si falla, demuestra un hallazgo. Corre contra Supabase local con la seed cargada.

const envFile = readFileSync('.env.local', 'utf8')
function envValue(key: string): string {
  const value = new RegExp(`^${key}=(.+)$`, 'm').exec(envFile)?.[1]?.trim()
  if (!value) throw new Error(`Falta ${key} en .env.local (pnpm env:local)`)
  return value
}
const SUPABASE_URL = envValue('VITE_SUPABASE_URL')
const PUBLISHABLE_KEY = envValue('VITE_SUPABASE_PUBLISHABLE_KEY')
const MAILPIT_URL = 'http://127.0.0.1:54324'

type Tokens = { access_token: string; refresh_token: string }

async function passwordLogin(request: APIRequestContext, email: string, password = SEED_PASSWORD) {
  const response = await request.post(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    headers: { apikey: PUBLISHABLE_KEY },
    data: { email, password },
  })
  expect(response.status(), await response.text()).toBe(200)
  return (await response.json()) as Tokens
}

function asUser(accessToken: string) {
  return { apikey: PUBLISHABLE_KEY, Authorization: `Bearer ${accessToken}` }
}

test.describe('API de datos: token de invitación y funciones privadas', () => {
  test('ni el owner puede leer ni usar token_hash por REST o GraphQL', async ({ request }) => {
    const { access_token } = await passwordLogin(request, 'owner.a@example.com')
    const headers = asUser(access_token)
    const rest = `${SUPABASE_URL}/rest/v1/organization_invitations`

    for (const query of [
      'select=token_hash',
      'select=*',
      'select=id&token_hash=eq.abc',
      'select=id&order=token_hash',
    ]) {
      const response = await request.get(`${rest}?${query}`, { headers })
      const body = await response.text()
      expect(response.ok(), `${query} → ${response.status()} ${body}`).toBe(false)
      expect(body, query).toContain('42501')
    }

    const graphql = await request.post(`${SUPABASE_URL}/graphql/v1`, {
      headers,
      data: { query: '{ organization_invitationsCollection { edges { node { id tokenHash } } } }' },
    })
    const graphqlBody = (await graphql.json()) as { data?: unknown; errors?: unknown[] }
    expect(graphqlBody.errors?.length ?? 0, JSON.stringify(graphqlBody)).toBeGreaterThan(0)
    expect(JSON.stringify(graphqlBody)).not.toMatch(/[0-9a-f]{64}/)
  })

  test('las funciones auxiliares del esquema private no se pueden llamar por la API', async ({
    request,
  }) => {
    const { access_token } = await passwordLogin(request, 'owner.b@example.com')
    for (const fn of ['is_org_member', 'has_org_role', 'shares_org_with', 'enforce_plan_limits']) {
      const response = await request.post(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
        headers: asUser(access_token),
        data: { p_organization_id: '00000000-0000-0000-0000-000000000000' },
      })
      expect(response.status(), `${fn}: ${await response.text()}`).toBe(404)
    }
  })

  test('owner.b no lee ni modifica la Org A por REST aunque conozca su id', async ({ request }) => {
    const ownerA = await passwordLogin(request, 'owner.a@example.com')
    const orgs = await request.get(
      `${SUPABASE_URL}/rest/v1/organizations?select=id&name=eq.Taller%20Demo%20A`,
      {
        headers: asUser(ownerA.access_token),
      },
    )
    const [{ id: orgA }] = (await orgs.json()) as { id: string }[]

    const ownerB = await passwordLogin(request, 'owner.b@example.com')
    const headers = { ...asUser(ownerB.access_token), Prefer: 'return=representation' }
    for (const table of [
      'organizations?id',
      'organization_members?organization_id',
      'tasks?organization_id',
      'pipelines?organization_id',
    ]) {
      const read = await request.get(`${SUPABASE_URL}/rest/v1/${table}=eq.${orgA}&select=*`, {
        headers,
      })
      expect(await read.json(), table).toEqual([])
    }
    const patch = await request.patch(`${SUPABASE_URL}/rest/v1/tasks?organization_id=eq.${orgA}`, {
      headers,
      data: { title: 'Hackeada por B' },
    })
    expect(await patch.json()).toEqual([])
    const remove = await request.delete(
      `${SUPABASE_URL}/rest/v1/organization_members?organization_id=eq.${orgA}`,
      {
        headers,
      },
    )
    expect(await remove.json()).toEqual([])
  })

  test('crear un embudo en la Org A no revela nada del plan de A (oráculo del trigger de límites)', async ({
    request,
  }) => {
    // Hallazgo 1, corregido en 20261117180000_security_fixes.sql.
    const ownerA = await passwordLogin(request, 'owner.a@example.com')
    const orgs = await request.get(
      `${SUPABASE_URL}/rest/v1/organizations?select=id&name=eq.Taller%20Demo%20A`,
      {
        headers: asUser(ownerA.access_token),
      },
    )
    const [{ id: orgA }] = (await orgs.json()) as { id: string }[]

    // owner.b no es miembro de A.
    const outsider = await passwordLogin(request, 'owner.b@example.com')
    const probe = async (organizationId: string) => {
      const response = await request.post(`${SUPABASE_URL}/rest/v1/pipelines`, {
        headers: asUser(outsider.access_token),
        data: { organization_id: organizationId, name: 'Sonda' },
      })
      return {
        status: response.status(),
        body: (await response.json()) as { code: string; message: string },
      }
    }
    const real = await probe(orgA)
    const invented = await probe('11111111-1111-4111-8111-111111111111')
    console.log('Org A real   →', real.status, real.body.code, real.body.message)
    console.log('Id inventado →', invented.status, invented.body.code, invented.body.message)
    expect(real).toEqual(invented)
  })
})

test.describe('Datos personales fuera de las URL (S9-4)', () => {
  test('buscar, revisar duplicados y elegir contacto no ponen nombres, correos ni teléfonos en ninguna URL', async ({
    page,
  }) => {
    // Todas las peticiones del navegador: la app, la API de datos, Auth y los estáticos.
    const urls: string[] = []
    page.on('request', (request) => urls.push(request.url()))
    await signIn(page, 'member.a@example.com')
    const base = `/app/${organizationIdFrom(page)}`
    const searchbox = page.getByRole('searchbox', { name: 'Buscar', exact: true })

    // Lista de contactos: por correo y por teléfono.
    await page.goto(`${base}/contactos`)
    await searchbox.fill('lucia.demo@example.com')
    await expect(page.getByText('Lucía Demo Hernández').first()).toBeVisible()
    await expect(page.getByText('José Demo Martínez')).toHaveCount(0)
    // Al recargar, la búsqueda sigue (vive en el historial del navegador) y la URL sigue sin ella.
    await page.reload()
    await expect(searchbox).toHaveValue('lucia.demo@example.com')
    await expect(page.getByText('Lucía Demo Hernández').first()).toBeVisible()
    await searchbox.fill('55 1111 0001')
    await expect(page.getByText('Lucía Demo Hernández').first()).toBeVisible()

    // Lista de oportunidades: por nombre del contacto.
    await page.goto(`${base}/oportunidades/lista`)
    await searchbox.fill('lucia demo')
    await expect(page.getByRole('link', { name: 'Mantenimiento de flotilla (demo)' })).toBeVisible()

    // Revisión de duplicados al crear un contacto (correo, teléfono y nombre).
    await page.goto(`${base}/contactos/nuevo`)
    await page.getByLabel('Nombre', { exact: true }).fill('Lucía')
    await page.getByLabel('Apellidos (opcional)').fill('Demo Hernández')
    await page.getByLabel('Correo (opcional)').fill('Lucia.Demo@Example.com')
    await page.getByLabel('Teléfono (opcional)').fill('55 1111 0001')
    await expect(
      page.getByRole('status').filter({ hasText: 'Este contacto ya existe' }),
    ).toBeVisible()

    // Selector de contacto de una oportunidad nueva.
    await page.goto(`${base}/oportunidades/nueva`)
    await page.getByLabel('Contacto', { exact: true }).fill('lucia demo')
    await expect(page.getByRole('button', { name: 'Elegir a Lucía Demo Hernández' })).toBeVisible()

    const personal = ['lucia', 'hernandez', 'example.com', '11110001', '1111 0001']
    const plain = (url: string) => {
      try {
        return decodeURIComponent(url.replaceAll('+', ' '))
      } catch {
        return url
      }
    }
    const leaked = urls.filter((url) => {
      const text = plain(url)
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase()
      return personal.some((value) => text.includes(value))
    })
    expect(urls.some((url) => url.includes('/rest/v1/rpc/search_contacts'))).toBe(true)
    expect(urls.some((url) => url.includes('/rest/v1/rpc/find_contact_duplicates'))).toBe(true)
    expect(urls.some((url) => url.includes('/rest/v1/rpc/search_leads'))).toBe(true)
    expect(leaked).toEqual([])
  })
})

test.describe('Redirecciones', () => {
  const PAYLOADS = [
    '//evil.example/robar',
    '/\\evil.example/robar',
    '\\/evil.example/robar',
    'https://evil.example/robar',
    'javascript:alert(document.domain)',
    '/\t/evil.example/robar',
    '/\n/evil.example/robar',
    ' //evil.example/robar',
    '/..//evil.example/robar',
    '/.//evil.example/robar',
    '/%2F/evil.example/robar',
    '/%5Cevil.example/robar',
    '///evil.example/robar',
  ]

  test('?next= después del login nunca saca al usuario del sitio', async ({ page, baseURL }) => {
    const external: string[] = []
    page.on('request', (request) => {
      if (!request.url().startsWith(baseURL!) && !request.url().startsWith(SUPABASE_URL))
        external.push(request.url())
    })
    page.on('dialog', (dialog) => {
      external.push(`dialog: ${dialog.message()}`)
      void dialog.dismiss()
    })
    await signIn(page, 'owner.b@example.com')

    for (const payload of PAYLOADS) {
      await page.goto(`/login?next=${encodeURIComponent(payload)}`)
      await page.waitForLoadState('networkidle')
      expect(new URL(page.url()).origin, `next=${JSON.stringify(payload)} → ${page.url()}`).toBe(
        new URL(baseURL!).origin,
      )
    }
    // Sin codificar (como lo pegaría un atacante en un enlace).
    for (const raw of [
      '//evil.example',
      '/%2F%2Fevil.example',
      '%2F%2Fevil.example',
      '/%5C%5Cevil.example',
      '/%09/evil.example',
    ]) {
      await page.goto(`/login?next=${raw}`)
      await page.waitForLoadState('networkidle')
      expect(new URL(page.url()).origin, `next=${raw} → ${page.url()}`).toBe(
        new URL(baseURL!).origin,
      )
    }
    expect(external).toEqual([])
  })

  test('Supabase Auth ignora un redirect_to externo en el correo de recuperación', async ({
    request,
  }) => {
    const email = 'outsider@example.com'
    await request.delete(`${MAILPIT_URL}/api/v1/search`, { params: { query: `to:"${email}"` } })
    const response = await request.post(
      `${SUPABASE_URL}/auth/v1/recover?redirect_to=${encodeURIComponent('https://evil.example/robar')}`,
      { headers: { apikey: PUBLISHABLE_KEY }, data: { email } },
    )
    expect(response.status(), await response.text()).toBe(200)
    const link = await waitForEmailLink(request, email, 'Restablece tu contraseña')
    console.log('Enlace del correo:', link)
    const verify = await request.get(link, { maxRedirects: 0 })
    const location = verify.headers()['location'] ?? ''
    console.log(
      'Redirección de /verify:',
      verify.status(),
      location
        .replace(/access_token=[^&]+/, 'access_token=…')
        .replace(/refresh_token=[^&]+/, 'refresh_token=…'),
    )
    expect(location).not.toContain('evil.example')
  })
})

type MailpitSearch = { messages: { ID: string; Subject: string }[] }

/** Espera un correo en Mailpit y devuelve su texto plano. */
async function waitForEmailText(request: APIRequestContext, to: string, subject: string) {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    const search = await request.get(`${MAILPIT_URL}/api/v1/search`, {
      params: { query: `to:"${to}"` },
    })
    const { messages } = (await search.json()) as MailpitSearch
    const message = messages.find((item) => item.Subject.includes(subject))
    if (message) {
      const detail = await request.get(`${MAILPIT_URL}/api/v1/message/${message.ID}`)
      return ((await detail.json()) as { Text: string }).Text
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  throw new Error(`No llegó a Mailpit el correo "${subject}" para ${to}`)
}

async function verificationCode(request: APIRequestContext, email: string) {
  const text = await waitForEmailText(request, email, 'Tu código de verificación')
  const code = /\b(\d{6})\b/.exec(text)?.[1]
  if (!code) throw new Error(`El correo no trae un código de 6 dígitos: ${text}`)
  return code
}

function jwtPayload(token: string): { exp: number; iat: number; session_id: string } {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as {
    exp: number
    iat: number
    session_id: string
  }
}

test.describe('Sesión', () => {
  // Hallazgo 3, riesgo aceptado (docs/SECURITY.md §7): el access token es un JWT sin estado y sigue
  // valiendo hasta que vence. Esta prueba fija lo que sí debe cumplirse.
  test('cerrar sesión borra la sesión local y revoca el refresh token; el access token vence en ≤ 1 h', async ({
    page,
    request,
  }) => {
    await signIn(page, 'owner.b@example.com')
    const stored = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((item) => /^sb-.+-auth-token$/.test(item))
      return key ? localStorage.getItem(key) : null
    })
    expect(stored).not.toBeNull()
    const { access_token, refresh_token } = JSON.parse(stored!) as Tokens
    const { exp, iat } = jwtPayload(access_token)
    expect(exp - iat).toBeLessThanOrEqual(3600)

    await page.getByRole('button', { name: /Tu cuenta:/ }).click()
    await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click()
    await page.waitForURL(/\/login/)
    expect(
      await page.evaluate(() =>
        Object.keys(localStorage).filter((item) => /^sb-.+-auth-token$/.test(item)),
      ),
    ).toEqual([])

    const refresh = await request.post(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      headers: { apikey: PUBLISHABLE_KEY },
      data: { refresh_token },
    })
    console.log('refresh_token tras cerrar sesión →', refresh.status())
    expect(refresh.ok()).toBe(false)
  })

  test.describe('cambio de contraseña (secure_password_change)', () => {
    let userId: string
    let email: string
    test.beforeEach(() => {
      email = uniqueEmail('reauth')
      userId = createConfirmedUser(email, SEED_PASSWORD, 'Prueba Reautenticación')
    })
    test.afterEach(() => deleteUser(userId))

    test('por API: una sesión de más de 24 h necesita el código del correo', async ({
      request,
    }) => {
      const { access_token } = await passwordLogin(request, email)
      const headers = asUser(access_token)
      const put = (data: object) => request.put(`${SUPABASE_URL}/auth/v1/user`, { headers, data })

      // Límite de Supabase: con una sesión reciente (< 24 h) no pide código (documentado en SECURITY.md §7).
      const fresh = await put({ password: 'Sesion-Reciente-2026' })
      console.log('sesión reciente, sin código →', fresh.status())
      expect(fresh.status()).toBe(200)
      // Y el dueño recibe el aviso por correo.
      expect(
        await waitForEmailText(request, email, 'Tu contraseña de CierreFlow cambió'),
      ).toContain(email)

      ageSessions(userId, 25)
      const old = await put({ password: 'Sesion-Robada-2026' })
      const oldBody = (await old.json()) as { error_code?: string }
      console.log('sesión de 25 h, sin código →', old.status(), oldBody.error_code)
      expect(old.status()).toBe(400)
      expect(oldBody.error_code).toBe('reauthentication_needed')

      const invented = await put({ password: 'Sesion-Robada-2026', nonce: '000000' })
      const inventedBody = (await invented.json()) as { error_code?: string }
      console.log('sesión de 25 h, código inventado →', invented.status(), inventedBody.error_code)
      expect(inventedBody.error_code).toBe('reauthentication_not_valid')

      const send = await request.get(`${SUPABASE_URL}/auth/v1/reauthenticate`, { headers })
      expect(send.status()).toBe(200)
      const code = await verificationCode(request, email)
      const withCode = await put({ password: 'Con-Codigo-2026', nonce: code })
      console.log('sesión de 25 h, código del correo →', withCode.status())
      expect(withCode.status()).toBe(200)
      await passwordLogin(request, email, 'Con-Codigo-2026')
    })

    test('en Mi perfil: con una sesión de más de 24 h se confirma con el código del correo', async ({
      page,
      request,
    }) => {
      await signIn(page, email)
      const orgPath = new URL(page.url()).pathname
      ageSessions(userId, 25)
      // Si quien no tiene negocio llega a /app/nuevo, el perfil no está disponible: se crea uno.
      if (orgPath === '/app/nuevo') {
        await page.getByLabel('Nombre del negocio').fill('Negocio de prueba reautenticación')
        await page.getByRole('button', { name: /Crear/ }).click()
        await page.waitForURL(/\/app\/[0-9a-f-]{36}$/)
      }
      await page.goto(`${new URL(page.url()).pathname}/perfil`)
      await page.getByLabel('Contraseña nueva', { exact: true }).fill('Desde-Perfil-2026')
      await page.getByLabel('Confirma la contraseña nueva').fill('Desde-Perfil-2026')
      await page.getByRole('button', { name: 'Cambiar contraseña' }).click()

      await expect(
        page.getByRole('status').filter({ hasText: 'te enviamos un código' }),
      ).toBeVisible()
      await page.getByLabel('Código de verificación').fill('000000')
      await page.getByRole('button', { name: 'Confirmar cambio' }).click()
      await expect(page.getByText('El código no es correcto o ya venció.')).toBeVisible()

      await page.getByLabel('Código de verificación').fill(await verificationCode(request, email))
      await page.getByRole('button', { name: 'Confirmar cambio' }).click()
      await expect(page.getByText('Tu contraseña se actualizó.')).toBeVisible()
      await passwordLogin(request, email, 'Desde-Perfil-2026')
    })
  })
})

test.describe('Cabeceras', () => {
  test('la app (HTML) trae CSP, X-Frame-Options y demás cabeceras de seguridad', async ({
    request,
  }) => {
    for (const path of ['/', '/login', '/app/x']) {
      const headers = (await request.get(path)).headers()
      const csp = headers['content-security-policy'] ?? ''
      console.log(path, { 'x-frame-options': headers['x-frame-options'], csp })
      expect(headers['x-frame-options'], path).toBe('DENY')
      expect(csp, path).toContain("frame-ancestors 'none'")
      expect(csp, path).toContain("script-src 'self'")
      expect(csp, path).toContain("object-src 'none'")
      expect(csp, path).toContain(`connect-src 'self' ${new URL(SUPABASE_URL).origin}`)
      expect(headers['x-content-type-options'], path).toBe('nosniff')
      expect(headers['referrer-policy'], path).toBe('no-referrer')
    }
    const api = await request.get('/api/v1/health')
    expect(api.headers()['x-frame-options']).toBe('SAMEORIGIN')
  })

  test('con la CSP activa la app funciona y el navegador no reporta violaciones', async ({
    page,
  }) => {
    // Como texto: las pruebas E2E no tienen los tipos del DOM.
    await page.addInitScript({
      content: `
        globalThis.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (event) => {
          globalThis.__cspViolations.push(event.violatedDirective + ' ' + event.blockedURI);
        });
      `,
    })
    const consoleViolations: string[] = []
    page.on('console', (message) => {
      if (/Content Security Policy|Refused to/i.test(message.text()))
        consoleViolations.push(message.text())
    })
    const read = () => page.evaluate<string[]>('globalThis.__cspViolations ?? []')

    await page.goto('/')
    await signIn(page, 'owner.a@example.com')
    await expect(page.getByRole('button', { name: /Negocio activo: Taller Demo A/ })).toBeVisible()
    const violations = [...(await read())]
    await page.goto(`${new URL(page.url()).pathname}/perfil`)
    await expect(page.getByRole('heading', { name: 'Mi perfil' })).toBeVisible()
    await expect(page.getByLabel('Nombre')).not.toHaveValue('')
    violations.push(...(await read()))
    await page.getByRole('button', { name: /Tu cuenta:/ }).click()
    await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click()
    await page.waitForURL(/\/login/)
    violations.push(...(await read()))

    expect(violations).toEqual([])
    expect(consoleViolations).toEqual([])
  })
})

test('clickjacking: un sitio ajeno no puede mostrar la app dentro de un iframe', async ({
  page,
  baseURL,
}) => {
  // "Sitio ajeno": servidores HTTP reales en 127.0.0.1 (otro origen y otro sitio que localhost).
  // Son locales porque Chromium bloquea que un sitio público cargue localhost (Local Network Access).
  // Control positivo: una página sin cabeceras SÍ se ve en el iframe; así el bloqueo de CierreFlow no
  // se confunde con un bloqueo del entorno.
  const control = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html')
    response.end('<h1>Pagina sin proteccion</h1>')
  })
  await new Promise<void>((resolve) => control.listen(0, resolve))
  const controlUrl = `http://localhost:${(control.address() as AddressInfo).port}/`
  const html = `<h1>Sitio ajeno</h1>
    <iframe id="control" src="${controlUrl}" width="400" height="100"></iframe>
    <iframe id="victima" src="${baseURL}/login" width="800" height="600"></iframe>`
  const attacker = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html')
    response.end(html)
  })
  await new Promise<void>((resolve) => attacker.listen(0, '127.0.0.1', resolve))
  const { port } = attacker.address() as AddressInfo
  try {
    const failed: string[] = []
    page.on('requestfailed', (request) =>
      failed.push(`${request.url()} ${request.failure()?.errorText}`),
    )
    await page.goto(`http://127.0.0.1:${port}/`)
    await expect(
      page.frameLocator('#control').getByRole('heading', { name: 'Pagina sin proteccion' }),
    ).toBeVisible()

    const heading = page.frameLocator('#victima').getByRole('heading', { name: 'Inicia sesión' })
    const shownInsideForeignSite = await expect(heading)
      .toBeVisible({ timeout: 5_000 })
      .then(
        () => true,
        () => false,
      )
    console.log(
      `¿El login se ve dentro de http://127.0.0.1:${port}/? →`,
      shownInsideForeignSite,
      failed,
    )
    expect(failed.filter((item) => item.includes('LOCAL_NETWORK_ACCESS'))).toEqual([])
    expect(shownInsideForeignSite).toBe(false)
  } finally {
    attacker.close()
    control.close()
  }
})
