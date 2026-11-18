import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

import { expect, test, type APIRequestContext } from '@playwright/test'

import { SEED_PASSWORD, signIn, waitForEmailLink } from './support/helpers'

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
    test.fail(
      true,
      'Hallazgo 1: el trigger enforce_plan_limits responde distinto para una organización real',
    )
    const ownerA = await passwordLogin(request, 'owner.a@example.com')
    const orgs = await request.get(
      `${SUPABASE_URL}/rest/v1/organizations?select=id&name=eq.Taller%20Demo%20A`,
      {
        headers: asUser(ownerA.access_token),
      },
    )
    const [{ id: orgA }] = (await orgs.json()) as { id: string }[]

    // owner.b no es miembro de A (outsider se reserva para la prueba de contraseña).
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

test.describe('Sesión', () => {
  test('después de cerrar sesión, el access token anterior ya no sirve', async ({
    page,
    request,
  }) => {
    test.fail(true, 'Hallazgo 3: el JWT sigue siendo válido hasta que vence (jwt_expiry = 3600 s)')
    await signIn(page, 'owner.b@example.com')
    const stored = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((item) => /^sb-.+-auth-token$/.test(item))
      return key ? localStorage.getItem(key) : null
    })
    expect(stored).not.toBeNull()
    const { access_token, refresh_token } = JSON.parse(stored!) as Tokens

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

    const reuse = await request.get(`${SUPABASE_URL}/rest/v1/organizations?select=name`, {
      headers: asUser(access_token),
    })
    console.log('access_token tras cerrar sesión →', reuse.status(), await reuse.text())
    expect(reuse.status()).toBe(401)
  })

  test('cambiar la contraseña con una sesión robada exige reautenticarse', async ({ request }) => {
    test.fail(true, 'Hallazgo 4: secure_password_change = false')
    const email = 'outsider@example.com'
    const { access_token } = await passwordLogin(request, email)
    const change = await request.put(`${SUPABASE_URL}/auth/v1/user`, {
      headers: asUser(access_token),
      data: { password: 'Tomada-por-atacante-2026' },
    })
    console.log('PUT /auth/v1/user {password} sin contraseña actual ni nonce →', change.status())
    try {
      expect(change.ok()).toBe(false)
    } finally {
      if (change.ok()) {
        const restore = await request.put(`${SUPABASE_URL}/auth/v1/user`, {
          headers: asUser(access_token),
          data: { password: SEED_PASSWORD },
        })
        expect(restore.status(), 'restaurar la contraseña de la seed').toBe(200)
      }
    }
  })
})

test.describe('Cabeceras', () => {
  test('la app (HTML) no se puede incrustar en un iframe de otro sitio', async ({ request }) => {
    test.fail(
      true,
      'Hallazgo 2: los estáticos se sirven sin X-Frame-Options ni CSP frame-ancestors',
    )
    for (const path of ['/', '/login', '/app/x']) {
      const response = await request.get(path)
      const headers = response.headers()
      console.log(path, {
        'x-frame-options': headers['x-frame-options'],
        'content-security-policy': headers['content-security-policy'],
      })
      const framingBlocked =
        /^(deny|sameorigin)$/i.test(headers['x-frame-options'] ?? '') ||
        /frame-ancestors/i.test(headers['content-security-policy'] ?? '')
      expect(framingBlocked, `${path} sin X-Frame-Options ni frame-ancestors`).toBe(true)
    }
    const api = await request.get('/api/v1/health')
    expect(api.headers()['x-frame-options']).toBe('SAMEORIGIN')
  })
})

test('clickjacking: un sitio ajeno no puede mostrar la app dentro de un iframe', async ({
  page,
  baseURL,
}) => {
  test.fail(true, 'Hallazgo 2: los estáticos se sirven sin X-Frame-Options ni CSP frame-ancestors')
  // "Sitio ajeno": un servidor HTTP real en 127.0.0.1 (otro origen y otro sitio que localhost).
  // Es local porque Chromium bloquea que un sitio público cargue localhost (Local Network Access);
  // en producción ambos serían públicos y ese bloqueo no existe.
  const html = `<h1>Sitio ajeno</h1><iframe id="victima" src="${baseURL}/login" width="800" height="600"></iframe>`
  const server = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html')
    response.end(html)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  try {
    const blocked: string[] = []
    page.on('requestfailed', (request) =>
      blocked.push(`${request.url()} ${request.failure()?.errorText}`),
    )
    await page.goto(`http://127.0.0.1:${port}/`)
    const heading = page.frameLocator('#victima').getByRole('heading', { name: 'Inicia sesión' })
    // Si la app bloqueara el iframe (X-Frame-Options / frame-ancestors), el formulario nunca aparecería.
    const shownInsideForeignSite = await expect(heading)
      .toBeVisible({ timeout: 5_000 })
      .then(
        () => true,
        () => false,
      )
    console.log(
      `¿El login se ve dentro de http://127.0.0.1:${port}/? →`,
      shownInsideForeignSite,
      blocked,
    )
    expect(shownInsideForeignSite).toBe(false)
  } finally {
    server.close()
  }
})
