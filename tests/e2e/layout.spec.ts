import { expect, test } from './support/fixtures'

import { signIn } from './support/helpers'

test('en el celular, el menú se abre con un botón y muestra navegación y negocio', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, 'owner.a@example.com')

  await expect(page.getByRole('link', { name: 'Inicio' })).toBeHidden()
  await page.getByRole('button', { name: 'Mostrar u ocultar el menú' }).click()

  const menu = page.getByRole('dialog', { name: 'Menú' })
  await expect(menu.getByRole('link', { name: 'Inicio' })).toBeVisible()
  await expect(menu.getByRole('button', { name: /Negocio activo: Taller Demo A/ })).toBeVisible()
  await expect(menu.getByText('Contactos')).toBeVisible()
})

test('perfil: cambiar el nombre se refleja en el menú de la cuenta', async ({ page, tenant }) => {
  // Cuenta propia de la prueba: cambiar el nombre de admin.a ensuciaba la seed ("Adán Editado …").
  await signIn(page, tenant.admin.email)
  await page.getByRole('button', { name: /^Tu cuenta:/ }).click()
  await page.getByRole('menuitem', { name: 'Mi perfil' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Mi perfil' })).toBeVisible()
  await expect(page.getByLabel('Correo')).toHaveValue(tenant.admin.email)

  const newName = `Adán Editado ${Date.now()}`
  await page.getByLabel('Nombre').fill(newName)
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByText('Guardamos tu nombre.')).toBeVisible()
  await expect(page.getByRole('button', { name: `Tu cuenta: ${newName}` })).toBeVisible()
})
