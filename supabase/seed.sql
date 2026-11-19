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

-- ── Términos y condiciones: los usuarios de prueba ya aceptaron la versión vigente ──
-- (en la app, cada persona la acepta al entrar; tests/e2e/terms.spec.ts prueba esa pantalla con cuentas nuevas).
insert into public.terms_acceptances (user_id, terms_version)
select u.id, (select max(v.version) from public.terms_versions v)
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

-- ── Contactos de prueba (sesión 4) ──────────────────────────────────────────
-- Nombres claramente de demo, correos @example.com y teléfonos ficticios.
insert into public.contacts (organization_id, first_name, last_name, email, phone, company_name, job_title,
                             source, notes, owner_id, created_by, created_at)
select o.id, c.first_name, c.last_name, c.email, c.phone, c.company_name, c.job_title, c.source, c.notes,
       c.owner_id, c.created_by, now() - c.age
from public.organizations o
cross join (values
  ('Lucía', 'Demo Hernández', 'lucia.demo@example.com', '+525511110001', 'Transportes Demo', 'Gerente de flota',
   'referral', 'Contacto de prueba.', 'aaaaaaaa-0000-4000-8000-000000000001'::uuid,
   'aaaaaaaa-0000-4000-8000-000000000001'::uuid, interval '30 days'),
  ('José', 'Demo Martínez', 'jose.demo@example.com', '+525511110002', null, null,
   'walk_in', null, 'aaaaaaaa-0000-4000-8000-000000000003'::uuid,
   'aaaaaaaa-0000-4000-8000-000000000003'::uuid, interval '20 days'),
  ('Refaccionaria', 'Demo', 'compras.refaccionaria@example.com', null, 'Refaccionaria Demo', 'Compras',
   'phone', null, null, 'aaaaaaaa-0000-4000-8000-000000000002'::uuid, interval '10 days'),
  ('Sofía', 'Demo Ruiz', null, '+525511110004', null, null,
   'whatsapp', null, 'aaaaaaaa-0000-4000-8000-000000000002'::uuid,
   'aaaaaaaa-0000-4000-8000-000000000002'::uuid, interval '5 days'),
  ('Ernesto', 'Demo López', 'ernesto.demo@example.com', '+14155550100', 'Flotilla Demo USA', null,
   'website', null, null, 'aaaaaaaa-0000-4000-8000-000000000001'::uuid, interval '1 day')
) as c(first_name, last_name, email, phone, company_name, job_title, source, notes, owner_id, created_by, age)
where o.name = 'Taller Demo A';

insert into public.activities (organization_id, contact_id, type, body, occurred_at, created_by)
select c.organization_id, c.id, 'note', 'Nota de prueba: pidió cotización de afinación.', now() - interval '2 days',
       'aaaaaaaa-0000-4000-8000-000000000003'
from public.contacts c where c.email = 'lucia.demo@example.com';

insert into public.contacts (organization_id, first_name, last_name, email, created_by)
select id, 'Contacto', 'Demo de B', 'contacto.b@example.com', 'bbbbbbbb-0000-4000-8000-000000000001'
from public.organizations where name = 'Taller Demo B';

-- ── Oportunidades de prueba (sesión 5) ──────────────────────────────────────
-- Servicios con "(demo)" en el nombre; valores en MXN sin IVA. Una vencida, una sin fecha, una ganada y una
-- perdida, para ver el Kanban, los filtros y el indicador de "pendiente".
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, next_follow_up_at,
                          owner_id, lost_reason, created_by, created_at)
select c.organization_id, c.id, p.id, s.id, l.title, l.value, now() + l.follow_up, l.owner_id, l.lost_reason,
       l.created_by, now() - l.age
from (values
  ('lucia.demo@example.com', 'Cotización enviada', 'Mantenimiento de flotilla (demo)', 45000.00, interval '-2 days',
   'aaaaaaaa-0000-4000-8000-000000000001'::uuid, null, 'aaaaaaaa-0000-4000-8000-000000000001'::uuid, interval '12 days'),
  ('jose.demo@example.com', 'Nuevo', 'Afinación mayor (demo)', 3500.00, null,
   'aaaaaaaa-0000-4000-8000-000000000003'::uuid, null, 'aaaaaaaa-0000-4000-8000-000000000003'::uuid, interval '3 days'),
  ('compras.refaccionaria@example.com', 'Negociación', 'Convenio de refacciones (demo)', 120000.00, interval '5 days',
   'aaaaaaaa-0000-4000-8000-000000000002'::uuid, null, 'aaaaaaaa-0000-4000-8000-000000000002'::uuid, interval '8 days'),
  ('lucia.demo@example.com', 'Ganado', 'Servicio de suspensión (demo)', 8000.00, null,
   'aaaaaaaa-0000-4000-8000-000000000001'::uuid, null, 'aaaaaaaa-0000-4000-8000-000000000001'::uuid, interval '20 days'),
  ('ernesto.demo@example.com', 'Perdido', 'Diagnóstico eléctrico (demo)', 2500.00, null,
   null, 'Eligió otro taller (dato de prueba).', 'aaaaaaaa-0000-4000-8000-000000000001'::uuid, interval '1 day')
) as l(email, stage, title, value, follow_up, owner_id, lost_reason, created_by, age)
join public.contacts c on c.email = l.email
join public.pipelines p on p.organization_id = c.organization_id and p.is_default
join public.pipeline_stages s on s.pipeline_id = p.id and s.name = l.stage;

-- Sofía entra en "Nuevo" y la admin la mueve a "Contactado": queda el cambio de etapa en su historial.
select set_config('request.jwt.claims', '{"sub": "aaaaaaaa-0000-4000-8000-000000000002", "role": "authenticated"}', true);
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, next_follow_up_at,
                          owner_id, created_by)
select c.organization_id, c.id, p.id, s.id, 'Cambio de frenos (demo)', 2800.00, now() + interval '2 days',
       'aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000002'
from public.contacts c
join public.pipelines p on p.organization_id = c.organization_id and p.is_default
join public.pipeline_stages s on s.pipeline_id = p.id and s.name = 'Nuevo'
where c.phone = '+525511110004';
update public.leads set stage_id = s.id
from public.pipeline_stages s
where leads.title = 'Cambio de frenos (demo)' and s.pipeline_id = leads.pipeline_id and s.name = 'Contactado';
select set_config('request.jwt.claims', '', true);

insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, created_by)
select c.organization_id, c.id, p.id, s.id, 'Oportunidad demo de B', 1000.00, 'bbbbbbbb-0000-4000-8000-000000000001'
from public.contacts c
join public.pipelines p on p.organization_id = c.organization_id and p.is_default
join public.pipeline_stages s on s.pipeline_id = p.id and s.position = 0
where c.email = 'contacto.b@example.com';

-- ── Tareas ligadas y responsables (sesión 6) ────────────────────────────────
-- Una tarea vencida de una oportunidad y una próxima de un contacto, para ver "Seguimientos pendientes".
insert into public.tasks (organization_id, title, description, due_at, priority, lead_id, created_by)
select l.organization_id, 'Llamar para dar seguimiento a la cotización (demo)', 'Dato de prueba.',
       now() - interval '3 hours', 'high', l.id, 'aaaaaaaa-0000-4000-8000-000000000001'
from public.leads l where l.title = 'Mantenimiento de flotilla (demo)';

insert into public.tasks (organization_id, title, due_at, priority, contact_id, created_by)
select c.organization_id, 'Enviar fotos del servicio terminado (demo)', now() + interval '1 day', 'normal', c.id,
       'aaaaaaaa-0000-4000-8000-000000000003'
from public.contacts c where c.email = 'lucia.demo@example.com';

insert into public.task_assignments (organization_id, task_id, user_id, assigned_by)
select t.organization_id, t.id, a.user_id, t.created_by
from public.tasks t
join (values
  ('Llamar a cliente demo para confirmar cita', 'aaaaaaaa-0000-4000-8000-000000000003'::uuid),
  ('Enviar cotización de prueba', 'aaaaaaaa-0000-4000-8000-000000000002'::uuid),
  ('Llamar para dar seguimiento a la cotización (demo)', 'aaaaaaaa-0000-4000-8000-000000000001'::uuid),
  ('Llamar para dar seguimiento a la cotización (demo)', 'aaaaaaaa-0000-4000-8000-000000000003'::uuid),
  ('Enviar fotos del servicio terminado (demo)', 'aaaaaaaa-0000-4000-8000-000000000003'::uuid),
  ('Tarea de prueba de la Org B', 'bbbbbbbb-0000-4000-8000-000000000001'::uuid)
) as a(title, user_id) on a.title = t.title;
