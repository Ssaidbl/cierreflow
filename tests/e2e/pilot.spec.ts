import { randomBytes } from 'node:crypto'

import { expectAccessible } from './support/axe'
import { expect, test } from './support/fixtures'
import { signIn } from './support/helpers'
import { ageSessions, localSql } from './support/local-db'

// Piloto cerrado (sesión 9B): la misma app con VITE_PILOT_MODE=closed (segundo servidor de playwright.config.ts).
// Sin registro público ni recuperación por correo: todo remite al contacto. Para quien la ve, es "acceso por
// invitación".
const CONTACT = 'piloto@example.com'
// La palabra "piloto" ya no se muestra (el correo de contacto de prueba sí la lleva: se excluye).
const NO_PILOT_WORDING = /piloto(?!@)/i

test('login: invita a escribir al contacto en lugar de registrarse o recuperar por correo', async ({
  page,
}) => {
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: 'Inicia sesión' })).toBeVisible()
  await expect(
    page.getByText('Acceso por invitación. ¿Quieres usar CierreFlow en tu negocio? Escríbenos a'),
  ).toBeVisible()
  const contacts = page.getByRole('link', { name: CONTACT })
  await expect(contacts).toHaveCount(2)
  await expect(contacts.first()).toHaveAttribute('href', `mailto:${CONTACT}`)
  await expect(page.getByText(/te ayudamos a\s+restablecerla/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Crea una gratis' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '¿Olvidaste tu contraseña?' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Aviso de privacidad' })).toHaveAttribute(
    'href',
    '/privacidad',
  )
  await expect(page.getByRole('link', { name: 'Términos y condiciones' })).toHaveAttribute(
    'href',
    '/terminos',
  )
  await expect(page.getByText(NO_PILOT_WORDING)).toHaveCount(0)
})

test('registro y recuperación no muestran formularios: acceso por invitación', async ({ page }) => {
  await page.goto('/registro')
  await expect(page.getByRole('heading', { name: 'Acceso por invitación' })).toBeVisible()
  await expect(
    page.getByText(
      'El acceso a CierreFlow es por invitación: nosotros creamos tu cuenta y te damos los datos para entrar.',
    ),
  ).toBeVisible()
  await expect(page.getByText(NO_PILOT_WORDING)).toHaveCount(0)
  await expect(page.getByRole('link', { name: CONTACT })).toBeVisible()
  await expect(page.getByLabel('Tu nombre')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Crear cuenta' })).toHaveCount(0)

  await page.goto('/recuperar')
  await expect(page.getByRole('heading', { name: 'Recupera tu contraseña' })).toBeVisible()
  await expect(page.getByText('Por ahora, restablecemos las contraseñas a mano.')).toBeVisible()
  await expect(page.getByText(NO_PILOT_WORDING)).toHaveCount(0)
  await expect(page.getByRole('link', { name: CONTACT })).toBeVisible()
  await expect(page.getByLabel('Correo')).toHaveCount(0)
})

test('portada: acceso por invitación y sin "Crear cuenta gratis"', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'CierreFlow' })).toBeVisible()
  const notice = page.getByTestId('pilot-notice')
  await expect(notice).toContainText('Acceso por invitación')
  await expect(notice).toContainText('¿Quieres usar CierreFlow en tu negocio? Escríbenos a')
  await expect(page.getByText(NO_PILOT_WORDING)).toHaveCount(0)
  await expect(page.getByRole('link', { name: CONTACT })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Crear cuenta gratis' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Iniciar sesión' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Aviso de privacidad' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Términos y condiciones' })).toBeVisible()
})

test('invitación sin sesión: solo "Iniciar sesión" y el contacto, sin "Crear mi cuenta"', async ({
  page,
  tenant,
}) => {
  // Un lugar libre (el plan admite 3 personas) y una invitación con un token conocido.
  // Mismo formato que genera create_invitation: 64 caracteres hexadecimales.
  const token = randomBytes(32).toString('hex')
  localSql(`
    delete from public.organization_members where user_id = '${tenant.member.id}';
    begin;
    select set_config('request.jwt.claims', json_build_object('sub', '${tenant.owner.id}', 'role', 'authenticated')::text, true);
    insert into public.organization_invitations (organization_id, email, role, token_hash, invited_by)
    values ('${tenant.organizationId}', 'empleado.piloto@example.com', 'member',
            encode(sha256(convert_to('${token}', 'UTF8')), 'hex'), '${tenant.owner.id}');
    commit;`)
  await page.goto(`/invitacion#token=${token}`)
  await expect(
    page.getByRole('heading', { name: `Te invitaron a ${tenant.organizationName}` }),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: 'Iniciar sesión' })).toBeVisible()
  await expect(
    page.getByText('El acceso a CierreFlow es por invitación: entra con la cuenta que te dieron.'),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: CONTACT })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Crear mi cuenta' })).toHaveCount(0)
  await expectAccessible(page, 'Invitación (piloto)')
})

test('las pantallas de acceso del piloto pasan el escaneo de accesibilidad (axe)', async ({
  page,
}) => {
  // Son las que ve producción (piloto cerrado): portada, login, registro y recuperación sin formularios.
  for (const path of ['/', '/login', '/registro', '/recuperar', '/privacidad', '/terminos']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    await expectAccessible(page, `${path} (piloto)`)
  }
})

test('Mi perfil: con más de 24 h de sesión pide volver a entrar (no un código que no llegaría) y después cambia la contraseña', async ({
  page,
  tenant,
}) => {
  await signIn(page, tenant.admin.email)
  ageSessions(tenant.admin.id, 25)
  await page.goto(`/app/${tenant.organizationId}/perfil`)
  await page.getByLabel('Contraseña nueva', { exact: true }).fill('NuevaClave2026')
  await page.getByLabel('Confirma la contraseña nueva').fill('NuevaClave2026')
  await page.getByRole('button', { name: 'Cambiar contraseña' }).click()
  await expect(page.getByText(/después de 24 horas con la sesión abierta/)).toBeVisible()
  await expect(page.getByLabel('Código de verificación')).toHaveCount(0)

  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await signIn(page, tenant.admin.email)
  await page.goto(`/app/${tenant.organizationId}/perfil`)
  await page.getByLabel('Contraseña nueva', { exact: true }).fill('NuevaClave2026')
  await page.getByLabel('Confirma la contraseña nueva').fill('NuevaClave2026')
  await page.getByRole('button', { name: 'Cambiar contraseña' }).click()
  // Sin la promesa de un correo que en el piloto no se envía.
  await expect(page.getByText('Tu contraseña se actualizó.', { exact: true })).toBeVisible()
})
