-- ⚠️ DATOS DE PRUEBA — solo para desarrollo local y pruebas. Nunca se cargan en producción.
-- Se aplica con `pnpm db:reset`. El plan `free` NO está aquí: lo crea una migración.
--
-- Usuarios (contraseña de todos, solo local: CierreFlow-Demo-2026)
--   owner.a@example.com   Owner de "Taller Demo A"
--   admin.a@example.com   Admin de "Taller Demo A"
--   member.a@example.com  Member de "Taller Demo A"
--   owner.b@example.com   Owner de "Taller Demo B"
--   outsider@example.com  Sin organización

-- ── Usuarios de Auth (con identidad de correo, para poder iniciar sesión) ───
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  extensions.crypt('CierreFlow-Demo-2026', extensions.gen_salt('bf')), now(),
  '{"provider": "email", "providers": ["email"]}', jsonb_build_object('full_name', u.full_name),
  now(), now(), '', '', '', '', '', '', '', ''
from (values
  ('aaaaaaaa-0000-4000-8000-000000000001'::uuid, 'owner.a@example.com', 'Olga Demo (Owner A)'),
  ('aaaaaaaa-0000-4000-8000-000000000002'::uuid, 'admin.a@example.com', 'Adán Demo (Admin A)'),
  ('aaaaaaaa-0000-4000-8000-000000000003'::uuid, 'member.a@example.com', 'Mara Demo (Member A)'),
  ('bbbbbbbb-0000-4000-8000-000000000001'::uuid, 'owner.b@example.com', 'Bruno Demo (Owner B)'),
  ('cccccccc-0000-4000-8000-000000000001'::uuid, 'outsider@example.com', 'Óscar Demo (sin negocio)')
) as u(id, email, full_name);

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email',
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true, 'phone_verified', false),
       now(), now(), now()
from auth.users u
where u.email like '%@example.com';

-- ── Organizaciones (con la RPC real, como cada owner) ───────────────────────
select set_config('request.jwt.claims', '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated"}', true);
select public.create_organization('Taller Demo A');
select set_config('request.jwt.claims', '{"sub": "bbbbbbbb-0000-4000-8000-000000000001", "role": "authenticated"}', true);
select public.create_organization('Taller Demo B');
select set_config('request.jwt.claims', '', true);

-- Equipo de la Org A (en la app esto se hace con invitaciones).
insert into public.organization_members (organization_id, user_id, role, invited_by)
select o.id, m.user_id, m.role, 'aaaaaaaa-0000-4000-8000-000000000001'
from public.organizations o
cross join (values
  ('aaaaaaaa-0000-4000-8000-000000000002'::uuid, 'admin'),
  ('aaaaaaaa-0000-4000-8000-000000000003'::uuid, 'member')
) as m(user_id, role)
where o.name = 'Taller Demo A';

update public.organizations
set legal_name = 'Taller Demo A, S.A. de C.V. (prueba)', tax_id = 'TDA010101AB1',
    business_email = 'contacto.taller.a@example.com', business_phone = '+525500000001',
    city = 'Ciudad de México', state = 'CDMX', postal_code = '06000', industry = 'Taller mecánico (demo)'
where name = 'Taller Demo A';

-- ── Tareas de prueba ────────────────────────────────────────────────────────
insert into public.tasks (organization_id, title, description, due_at, priority, created_by)
select o.id, t.title, t.description, now() + t.due_in, t.priority, t.created_by
from public.organizations o
cross join (values
  ('Llamar a cliente demo para confirmar cita', 'Dato de prueba.', interval '-1 day', 'high',
   'aaaaaaaa-0000-4000-8000-000000000003'::uuid),
  ('Enviar cotización de prueba', null, interval '2 days', 'normal', 'aaaaaaaa-0000-4000-8000-000000000002'::uuid),
  ('Revisar inventario demo', null, null, 'low', 'aaaaaaaa-0000-4000-8000-000000000001'::uuid)
) as t(title, description, due_in, priority, created_by)
where o.name = 'Taller Demo A';

insert into public.tasks (organization_id, title, due_at, created_by)
select id, 'Tarea de prueba de la Org B', now() + interval '1 day', 'bbbbbbbb-0000-4000-8000-000000000001'
from public.organizations where name = 'Taller Demo B';
