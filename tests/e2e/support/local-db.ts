import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'

// Acceso directo a la base de Supabase LOCAL (contenedor de la CLI) para preparar escenarios que la API
// no permite, como envejecer una sesión. Solo para pruebas locales: nunca apunta a otra base.
const CONTAINER = 'supabase_db_cierreflow'

function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

export function localSql(sql: string): string {
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      CONTAINER,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-X',
      '-qtA',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input: sql, encoding: 'utf8' },
  ).trim()
}

/** Crea un usuario con correo confirmado y contraseña (como la seed). Devuelve su id. */
export function createConfirmedUser(email: string, password: string, fullName: string): string {
  const id = randomUUID()
  localSql(`
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
      email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token,
      reauthentication_token)
    values ('00000000-0000-0000-0000-000000000000', ${sqlLiteral(id)}, 'authenticated', 'authenticated',
      ${sqlLiteral(email)}, extensions.crypt(${sqlLiteral(password)}, extensions.gen_salt('bf')), now(),
      '{"provider": "email", "providers": ["email"]}', jsonb_build_object('full_name', ${sqlLiteral(fullName)}),
      now(), now(), '', '', '', '', '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), ${sqlLiteral(id)}, ${sqlLiteral(id)}, 'email',
      jsonb_build_object('sub', ${sqlLiteral(id)}, 'email', ${sqlLiteral(email)}, 'email_verified', true),
      now(), now(), now());
  `)
  return id
}

/** Hace que todas las sesiones del usuario parezcan creadas hace `hours` horas. */
export function ageSessions(userId: string, hours: number): void {
  const ago = `now() - interval '${Math.trunc(hours)} hours'`
  localSql(
    `update auth.sessions set created_at = ${ago}, updated_at = ${ago}, refreshed_at = ${ago} where user_id = ${sqlLiteral(userId)};`,
  )
}

/** Borra la cuenta de prueba. Un owner no puede irse de su negocio, así que primero se borran sus negocios. */
export function deleteUser(userId: string): void {
  localSql(`
    delete from public.organizations where id in (
      select organization_id from public.organization_members where user_id = ${sqlLiteral(userId)} and role = 'owner');
    delete from auth.users where id = ${sqlLiteral(userId)};
  `)
}
