import { expect, test } from '@playwright/test'

import { organizationIdFrom, signIn } from './support/helpers'

// ROADMAP sesión 3, criterio 2.
test('el usuario de la Org B no puede ver /app/<organización de A> y la red no trae datos de A', async ({
  browser,
}) => {
  // Id real de "Taller Demo A", visto por su owner.
  const contextA = await browser.newContext()
  const pageA = await contextA.newPage()
  await signIn(pageA, 'owner.a@example.com')
  const organizationA = organizationIdFrom(pageA)
  await expect(pageA.getByRole('button', { name: /Negocio activo: Taller Demo A/ })).toBeVisible()
  await contextA.close()

  const contextB = await browser.newContext()
  const pageB = await contextB.newPage()
  await signIn(pageB, 'owner.b@example.com')
  const organizationB = organizationIdFrom(pageB)
  expect(organizationB).not.toBe(organizationA)

  const apiBodies: string[] = []
  pageB.on('response', async (response) => {
    if (response.url().includes('/rest/v1/')) apiBodies.push(await response.text().catch(() => ''))
  })

  await pageB.goto(`/app/${organizationA}`)
  await expect(pageB.getByRole('heading', { name: 'No tienes acceso' })).toBeVisible()
  await expect(pageB.getByText('Taller Demo A')).toHaveCount(0)
  await expect(pageB.getByRole('navigation')).toHaveCount(0)

  expect(apiBodies.length).toBeGreaterThan(0)
  for (const body of apiBodies) {
    expect(body).not.toContain(organizationA)
    expect(body).not.toContain('Taller Demo A')
  }

  // "Ir a mis negocios" lo regresa a su propio negocio.
  await pageB.getByRole('link', { name: 'Ir a mis negocios' }).click()
  await expect(pageB).toHaveURL(new RegExp(`/app/${organizationB}$`))
  await contextB.close()
})
