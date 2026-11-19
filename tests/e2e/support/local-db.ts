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

/**
 * Crea un usuario con correo confirmado y contraseña (como la seed). Devuelve su id. Por defecto ya aceptó los
 * Términos y condiciones vigentes, como los de la seed; `{ acceptTerms: false }` para probar la pantalla de
 * aceptación (tests/e2e/terms.spec.ts).
 */
export function createConfirmedUser(
  email: string,
  password: string,
  fullName: string,
  { acceptTerms = true }: { acceptTerms?: boolean } = {},
): string {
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
    ${acceptTerms ? acceptCurrentTermsSql([id]) : ''}
  `)
  return id
}

/** SQL que registra que esas cuentas aceptaron la versión vigente de los términos (como la seed). */
function acceptCurrentTermsSql(userIds: readonly string[]): string {
  return `insert into public.terms_acceptances (user_id, terms_version)
    select u.id, (select max(v.version) from public.terms_versions v)
    from unnest(array[${userIds.map(sqlLiteral).join(', ')}]::uuid[]) as u(id);`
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

/** Borra una cuenta creada por la interfaz (registro) a partir de su correo, con sus negocios. */
export function deleteUserByEmail(email: string): void {
  const id = localSql(`select id from auth.users where email = ${sqlLiteral(email)};`)
  if (id) deleteUser(id)
}

export type TenantUser = { id: string; email: string; name: string }
export type Tenant = {
  organizationId: string
  organizationName: string
  owner: TenantUser
  admin: TenantUser
  member: TenantUser
  /** Borra el negocio (con todos sus datos) y las tres cuentas. */
  cleanup: () => void
}

/**
 * Negocio propio para una prueba que modifica datos: tres cuentas nuevas (owner, admin y member, con los
 * mismos nombres visibles que la seed y su contraseña) y una copia de los contactos, oportunidades, tareas y
 * notas de prueba de "Taller Demo A". Así ninguna prueba toca la seed y cada una puede borrar lo suyo.
 *
 * Por defecto las tres cuentas ya aceptaron los Términos y condiciones vigentes. Con `{ acceptTerms: false }`
 * ninguna los ha aceptado (create_organization no lo exige): sirve para probar lo que se puede hacer antes de
 * aceptarlos (tests/e2e/terms.spec.ts). Se omite el insert porque una aceptación ya no se puede borrar.
 */
export function createTenant({ acceptTerms = true }: { acceptTerms?: boolean } = {}): Tenant {
  const tag = `${Date.now().toString(36)}${randomUUID().slice(0, 6)}`
  const person = (role: string, name: string): TenantUser => ({
    id: randomUUID(),
    email: `${role}.${tag}@example.com`,
    name,
  })
  const owner = person('owner', 'Olga Demo (Owner A)')
  const admin = person('admin', 'Adán Demo (Admin A)')
  const member = person('member', 'Mara Demo (Member A)')
  const organizationName = `Taller E2E ${tag}`
  const org = `(select id from public.organizations where name = ${sqlLiteral(organizationName)})`
  const [o, a, m] = [owner.id, admin.id, member.id].map(sqlLiteral)
  const claims = (id: string) =>
    `select set_config('request.jwt.claims', json_build_object('sub', ${sqlLiteral(id)}, 'role', 'authenticated')::text, true);`

  localSql(`
    begin;
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
      email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token,
      reauthentication_token)
    select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
      extensions.crypt('CierreFlow-Demo-2026', extensions.gen_salt('bf')), now(),
      '{"provider": "email", "providers": ["email"]}', jsonb_build_object('full_name', u.full_name),
      now(), now(), '', '', '', '', '', '', '', ''
    from (values
      (${o}::uuid, ${sqlLiteral(owner.email)}, ${sqlLiteral(owner.name)}),
      (${a}::uuid, ${sqlLiteral(admin.email)}, ${sqlLiteral(admin.name)}),
      (${m}::uuid, ${sqlLiteral(member.email)}, ${sqlLiteral(member.name)})
    ) as u(id, email, full_name);
    insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
    select gen_random_uuid(), u.id, u.id::text, 'email',
      jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true, 'phone_verified', false),
      now(), now(), now()
    from auth.users u where u.id in (${o}, ${a}, ${m});
    ${acceptTerms ? acceptCurrentTermsSql([owner.id, admin.id, member.id]) : ''}

    ${claims(owner.id)}
    select public.create_organization(${sqlLiteral(organizationName)});
    select set_config('request.jwt.claims', '', true);

    insert into public.organization_members (organization_id, user_id, role, invited_by)
    select ${org}, x.user_id, x.role, ${o}
    from (values (${a}::uuid, 'admin'), (${m}::uuid, 'member')) as x(user_id, role);

    insert into public.tasks (organization_id, title, description, due_at, priority, created_by)
    select ${org}, t.title, t.description, now() + t.due_in, t.priority, t.created_by
    from (values
      ('Llamar a cliente demo para confirmar cita', 'Dato de prueba.', interval '-1 day', 'high', ${m}::uuid),
      ('Enviar cotización de prueba', null, interval '2 days', 'normal', ${a}::uuid),
      ('Revisar inventario demo', null, null, 'low', ${o}::uuid)
    ) as t(title, description, due_in, priority, created_by);

    insert into public.contacts (organization_id, first_name, last_name, email, phone, company_name, job_title,
                                 source, notes, owner_id, created_by, created_at)
    select ${org}, c.first_name, c.last_name, c.email, c.phone, c.company_name, c.job_title, c.source, c.notes,
           c.owner_id, c.created_by, now() - c.age
    from (values
      ('Lucía', 'Demo Hernández', 'lucia.demo@example.com', '+525511110001', 'Transportes Demo', 'Gerente de flota',
       'referral', 'Contacto de prueba.', ${o}::uuid, ${o}::uuid, interval '30 days'),
      ('José', 'Demo Martínez', 'jose.demo@example.com', '+525511110002', null, null,
       'walk_in', null, ${m}::uuid, ${m}::uuid, interval '20 days'),
      ('Refaccionaria', 'Demo', 'compras.refaccionaria@example.com', null, 'Refaccionaria Demo', 'Compras',
       'phone', null, null, ${a}::uuid, interval '10 days'),
      ('Sofía', 'Demo Ruiz', null, '+525511110004', null, null,
       'whatsapp', null, ${a}::uuid, ${a}::uuid, interval '5 days'),
      ('Ernesto', 'Demo López', 'ernesto.demo@example.com', '+14155550100', 'Flotilla Demo USA', null,
       'website', null, null, ${o}::uuid, interval '1 day')
    ) as c(first_name, last_name, email, phone, company_name, job_title, source, notes, owner_id, created_by, age);

    insert into public.activities (organization_id, contact_id, type, body, occurred_at, created_by)
    select c.organization_id, c.id, 'note', 'Nota de prueba: pidió cotización de afinación.', now() - interval '2 days', ${m}
    from public.contacts c where c.organization_id = ${org} and c.email = 'lucia.demo@example.com';

    insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, next_follow_up_at,
                              owner_id, lost_reason, created_by, created_at)
    select c.organization_id, c.id, p.id, s.id, l.title, l.value, now() + l.follow_up, l.owner_id, l.lost_reason,
           l.created_by, now() - l.age
    from (values
      ('lucia.demo@example.com', 'Cotización enviada', 'Mantenimiento de flotilla (demo)', 45000.00, interval '-2 days',
       ${o}::uuid, null, ${o}::uuid, interval '12 days'),
      ('jose.demo@example.com', 'Nuevo', 'Afinación mayor (demo)', 3500.00, null, ${m}::uuid, null, ${m}::uuid, interval '3 days'),
      ('compras.refaccionaria@example.com', 'Negociación', 'Convenio de refacciones (demo)', 120000.00, interval '5 days',
       ${a}::uuid, null, ${a}::uuid, interval '8 days'),
      ('lucia.demo@example.com', 'Ganado', 'Servicio de suspensión (demo)', 8000.00, null, ${o}::uuid, null, ${o}::uuid, interval '20 days'),
      ('ernesto.demo@example.com', 'Perdido', 'Diagnóstico eléctrico (demo)', 2500.00, null,
       null, 'Eligió otro taller (dato de prueba).', ${o}::uuid, interval '1 day')
    ) as l(email, stage, title, value, follow_up, owner_id, lost_reason, created_by, age)
    join public.contacts c on c.organization_id = ${org} and c.email = l.email
    join public.pipelines p on p.organization_id = c.organization_id and p.is_default
    join public.pipeline_stages s on s.pipeline_id = p.id and s.name = l.stage;

    ${claims(admin.id)}
    insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, next_follow_up_at,
                              owner_id, created_by)
    select c.organization_id, c.id, p.id, s.id, 'Cambio de frenos (demo)', 2800.00, now() + interval '2 days', ${a}, ${a}
    from public.contacts c
    join public.pipelines p on p.organization_id = c.organization_id and p.is_default
    join public.pipeline_stages s on s.pipeline_id = p.id and s.name = 'Nuevo'
    where c.organization_id = ${org} and c.phone = '+525511110004';
    update public.leads set stage_id = s.id
    from public.pipeline_stages s
    where leads.organization_id = ${org} and leads.title = 'Cambio de frenos (demo)'
      and s.pipeline_id = leads.pipeline_id and s.name = 'Contactado';
    select set_config('request.jwt.claims', '', true);

    insert into public.tasks (organization_id, title, description, due_at, priority, lead_id, created_by)
    select l.organization_id, 'Llamar para dar seguimiento a la cotización (demo)', 'Dato de prueba.',
           now() - interval '3 hours', 'high', l.id, ${o}
    from public.leads l where l.organization_id = ${org} and l.title = 'Mantenimiento de flotilla (demo)';
    insert into public.tasks (organization_id, title, due_at, priority, contact_id, created_by)
    select c.organization_id, 'Enviar fotos del servicio terminado (demo)', now() + interval '1 day', 'normal', c.id, ${m}
    from public.contacts c where c.organization_id = ${org} and c.email = 'lucia.demo@example.com';

    insert into public.task_assignments (organization_id, task_id, user_id, assigned_by)
    select t.organization_id, t.id, x.user_id, t.created_by
    from public.tasks t
    join (values
      ('Llamar a cliente demo para confirmar cita', ${m}::uuid),
      ('Enviar cotización de prueba', ${a}::uuid),
      ('Llamar para dar seguimiento a la cotización (demo)', ${o}::uuid),
      ('Llamar para dar seguimiento a la cotización (demo)', ${m}::uuid),
      ('Enviar fotos del servicio terminado (demo)', ${m}::uuid)
    ) as x(title, user_id) on x.title = t.title
    where t.organization_id = ${org};
    commit;
  `)
  const organizationId = localSql(
    `select id from public.organizations where name = ${sqlLiteral(organizationName)};`,
  )
  if (!organizationId) throw new Error(`No se creó el negocio de prueba ${organizationName}`)

  return {
    organizationId,
    organizationName,
    owner,
    admin,
    member,
    cleanup: () => {
      // El negocio se borra con todo lo suyo (deleteUser del owner); después, las otras dos cuentas.
      deleteUser(owner.id)
      localSql(`delete from auth.users where id in (${a}, ${m});`)
    },
  }
}
