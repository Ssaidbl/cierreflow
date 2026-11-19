-- Envíos repetidos sin duplicados (auditoría de cumplimiento, 2026-11-18).
-- Cada formulario de creación manda un `request_id` (UUID generado una vez por formulario). Si la misma
-- petición llega dos veces (doble clic, reintento después de un corte de red), la base no crea un segundo
-- registro: las RPC devuelven el que ya existe y los insert directos chocan con un índice único.
begin;
\ir _fixtures.psql

select plan(38);

\set rid1 '1d000000-0000-4000-8000-000000000001'
\set rid2 '1d000000-0000-4000-8000-000000000002'
\set rid3 '1d000000-0000-4000-8000-000000000003'

-- ── 1. Estructura ───────────────────────────────────────────────────────────
select has_column('public', 'organizations', 'request_id', '1.1 organizations.request_id');
select has_column('public', 'contacts', 'request_id', '1.2 contacts.request_id');
select has_column('public', 'leads', 'request_id', '1.3 leads.request_id');
select has_column('public', 'tasks', 'request_id', '1.4 tasks.request_id');
select ok(has_column_privilege('authenticated', 'public.contacts', 'request_id', 'INSERT'),
  '1.5 authenticated manda el request_id al crear un contacto');
select ok(has_column_privilege('authenticated', 'public.leads', 'request_id', 'INSERT'),
  '1.6 authenticated manda el request_id al crear una oportunidad');
select ok(not has_column_privilege('authenticated', 'public.contacts', 'request_id', 'UPDATE')
          and not has_column_privilege('authenticated', 'public.leads', 'request_id', 'UPDATE')
          and not has_column_privilege('authenticated', 'public.tasks', 'request_id', 'UPDATE')
          and not has_column_privilege('authenticated', 'public.organizations', 'request_id', 'UPDATE'),
  '1.7 nadie cambia un request_id después de crear');
select ok(not has_column_privilege('authenticated', 'public.organizations', 'request_id', 'INSERT')
          and has_column_privilege('authenticated', 'public.tasks', 'request_id', 'INSERT'),
  '1.8 negocios solo con su RPC (definer); create_task es invoker y necesita el privilegio');
select has_function('public', 'create_organization', array['text', 'uuid', 'text'],
  '1.9 create_organization(nombre, request_id, giro)');
select hasnt_function('public', 'create_organization', array['text', 'uuid'],
  '1.10 sin la versión anterior (una sola firma para PostgREST)');
select has_function('public', 'create_task',
  array['uuid', 'text', 'text', 'timestamp with time zone', 'text', 'uuid', 'uuid', 'uuid[]', 'uuid'],
  '1.11 create_task(…, request_id)');
select hasnt_function('public', 'create_task',
  array['uuid', 'text', 'text', 'timestamp with time zone', 'text', 'uuid', 'uuid', 'uuid[]'],
  '1.12 sin la versión anterior de create_task');

-- ── 2. Crear negocio ────────────────────────────────────────────────────────
select pg_temp.login_as(:'outsider');
select public.create_organization('Negocio Repetido', :'rid1') as org_x \gset
select is(public.create_organization('Negocio Repetido', :'rid1'), :'org_x'::uuid,
  '2.1 el mismo request_id devuelve el mismo negocio');
select pg_temp.logout();
select is((select count(*)::int from public.organizations where created_by = :'outsider'), 1,
  '2.2 solo existe un negocio');
select is((select count(*)::int from public.organization_members where organization_id = :'org_x'), 1,
  '2.3 una sola membresía');
select is((select count(*)::int from public.pipeline_stages where organization_id = :'org_x'), 6,
  '2.4 un solo embudo con sus 6 etapas');

-- Con el máximo de 2 negocios, repetir el segundo sigue devolviéndolo (no el error del límite).
select pg_temp.login_as(:'outsider');
select public.create_organization('Segundo Negocio', :'rid2') as org_y \gset
select is(public.create_organization('Segundo Negocio', :'rid2'), :'org_y'::uuid,
  '2.5 en el límite, repetir devuelve el negocio ya creado');
select throws_ok(format('select public.create_organization(%L, %L)', 'Tercero', :'rid3'), 'P0001',
  'Ya eres propietario de 2 negocios, el máximo permitido.',
  '2.6 un request_id nuevo sí respeta el máximo');

-- El request_id de otra persona no le da su negocio.
select pg_temp.login_as(:'owner_b');
select isnt(public.create_organization('Negocio de B', :'rid1'), :'org_x'::uuid,
  '2.7 otra cuenta con el mismo request_id crea el suyo, no recibe el ajeno');
select pg_temp.login_as(:'admin_a');
select public.create_organization('Sin request_id') as org_plain_1 \gset
select isnt(public.create_organization('Sin request_id'), :'org_plain_1'::uuid,
  '2.8 sin request_id funciona como siempre (cada llamada crea uno)');
select pg_temp.logout();

-- ── 3. Crear tarea ──────────────────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select public.create_task(p_organization_id := :'org_a', p_title := 'Llamar dos veces',
  p_assignee_ids := array[:'member_a', :'admin_a']::uuid[], p_request_id := :'rid1') as task_x \gset
select is(public.create_task(p_organization_id := :'org_a', p_title := 'Llamar dos veces',
  p_assignee_ids := array[:'member_a', :'admin_a']::uuid[], p_request_id := :'rid1'), :'task_x'::uuid,
  '3.1 el mismo request_id devuelve la misma tarea');
select pg_temp.logout();
select is((select count(*)::int from public.tasks where organization_id = :'org_a' and title = 'Llamar dos veces'),
  1, '3.2 solo existe una tarea');
select is((select count(*)::int from public.task_assignments where task_id = :'task_x'), 2,
  '3.3 sus responsables no se duplican');

select pg_temp.login_as(:'owner_b');
select isnt(public.create_task(p_organization_id := :'org_b', p_title := 'Tarea B', p_request_id := :'rid1'),
  :'task_x'::uuid, '3.4 el mismo request_id en otro negocio es otra tarea');
select throws_ok(
  format('select public.create_task(p_organization_id := %L, p_title := %L, p_request_id := %L)',
         :'org_a', 'Intruso', :'rid1'),
  '42501', null, '3.5 B no obtiene ni crea nada en A con un request_id de A');
select pg_temp.logout();

-- Otra persona del mismo negocio con ese request_id no recibe la tarea ajena: la base lo rechaza.
select pg_temp.login_as(:'admin_a');
select throws_ok(
  format('select public.create_task(p_organization_id := %L, p_title := %L, p_request_id := %L)',
         :'org_a', 'Ajena', :'rid1'),
  '23505', null, '3.6 un request_id de otra persona no devuelve su tarea');
select pg_temp.logout();

-- ── 4. Crear contacto (insert directo) ──────────────────────────────────────
select pg_temp.login_as(:'member_a');
insert into public.contacts (organization_id, first_name, request_id) values (:'org_a', 'Repetido', :'rid1');
select throws_ok(
  format('insert into public.contacts (organization_id, first_name, request_id) values (%L, %L, %L)',
         :'org_a', 'Repetido', :'rid1'),
  '23505', null, '4.1 el segundo insert con el mismo request_id se rechaza');
select is((select count(*)::int from public.contacts where organization_id = :'org_a' and request_id = :'rid1'),
  1, '4.2 la app encuentra el contacto ya creado por su request_id');
select throws_ok(
  format('update public.contacts set request_id = %L where request_id = %L', :'rid2', :'rid1'),
  '42501', null, '4.3 el request_id no se cambia');
select pg_temp.login_as(:'owner_b');
insert into public.contacts (organization_id, first_name, request_id) values (:'org_b', 'Repetido B', :'rid1');
select is((select count(*)::int from public.contacts where request_id = :'rid1'), 1,
  '4.4 el mismo request_id en otro negocio sí se guarda, y B solo ve el suyo');
select pg_temp.logout();

-- ── 5. Crear oportunidad (insert directo) ───────────────────────────────────
select id as contact_x from public.contacts where organization_id = :'org_a' and request_id = :'rid1' \gset
select pg_temp.login_as(:'member_a');
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, request_id)
values (:'org_a', :'contact_x', :'pipeline_a', :'stage_a_new', 'Servicio repetido', :'rid1');
select throws_ok(
  format('insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, request_id)'
         ' values (%L, %L, %L, %L, %L, %L)',
         :'org_a', :'contact_x', :'pipeline_a', :'stage_a_new', 'Servicio repetido', :'rid1'),
  '23505', null, '5.1 la segunda oportunidad con el mismo request_id se rechaza');
select is((select count(*)::int from public.leads where organization_id = :'org_a' and request_id = :'rid1'),
  1, '5.2 solo existe una oportunidad');
select pg_temp.logout();

-- ── 6. Invitaciones: ya no se duplican (índice de pendientes por correo) ────
select pg_temp.login_as(:'owner_b');
select public.create_invitation(:'org_b', 'repetida@example.com', 'member') is not null as first_ok \gset
select ok(:'first_ok'::boolean, '6.1 la primera invitación se crea');
select throws_ok(format('select public.create_invitation(%L, %L, %L)', :'org_b', 'Repetida@Example.com', 'member'),
  'P0001', 'Ya hay una invitación vigente para ese correo.',
  '6.2 la segunda al mismo correo (con otras mayúsculas) se rechaza con un mensaje claro');
select pg_temp.logout();
select is((select count(*)::int from public.organization_invitations
           where organization_id = :'org_b' and email_normalized = 'repetida@example.com'),
  1, '6.3 solo hay una invitación pendiente');

-- ── 7. La bitácora no guarda el request_id ──────────────────────────────────
select is((select count(*)::int from public.audit_logs
           where table_name in ('organizations', 'contacts', 'leads') and changes ? 'request_id'),
  0, '7.1 ningún registro de la bitácora menciona request_id');
select ok(exists (select 1 from public.audit_logs where table_name = 'contacts' and action = 'insert'
                  and record_id = (select id::text from public.contacts where organization_id = :'org_a'
                                   and request_id = :'rid1')),
  '7.2 la creación del contacto sí quedó en la bitácora');
select ok(exists (select 1 from public.audit_logs where table_name = 'organizations' and action = 'insert'
                  and record_id = :'org_x'),
  '7.3 la creación del negocio sí quedó en la bitácora');

select * from finish();
rollback;
