-- Términos y condiciones (2026-11-19): catálogo de versiones y aceptaciones registradas.
-- Cada persona acepta la versión vigente al entrar por primera vez y cada vez que cambia. Se guarda usuario, versión
-- y fecha. Cada quien ve solo lo suyo; nadie puede editar ni borrar una aceptación (ni por la API ni el
-- administrador); solo desaparecen junto con la cuenta (cancelación ARCO). La aceptación del Owner cuenta como la
-- del negocio: private.organization_terms_status la consulta (solo el administrador, no la API).
begin;
\ir _fixtures.psql

select plan(55);

\set v1 '2026-11-21.1'
\set v_prev '2026-11-19.2'
\set v0 '2026-11-19'
\set v2 '2026-12-01'

-- ── 1. Estructura y privilegios ─────────────────────────────────────────────
select has_table('public', 'terms_versions', '1.1 existe el catálogo de versiones');
select has_table('public', 'terms_acceptances', '1.2 existe el registro de aceptaciones');
select is((select max(version) from public.terms_versions), :'v1', '1.3 la versión vigente es la 3: 2026-11-21.1 (sin garantía ni reembolsos)');
select is((select array_agg(version order by version) from public.terms_versions),
  array[:'v0', :'v_prev', :'v1']::text[],
  '1.3b el catálogo conserva las versiones anteriores (la primera y la 2) y la 3');
select throws_ok($$insert into public.terms_versions (version, summary) values ('2026-11-19.10', 'x')$$, '23514', null,
  '1.3c una versión es un día con ".1" a ".9", para que la mayor como texto sea siempre la vigente');
select throws_ok($$insert into public.terms_versions (version, summary) values ('2026-11-22.0', 'x')$$, '23514', null,
  '1.3d ".0" no es una versión válida');
select ok((select summary ~ 'garantía de 30 días' and summary ~ 'no es reembolsable'
                  and summary ~ 'no hay reembolso de periodos ya pagados'
           from public.terms_versions where version = :'v1'),
  '1.3e el resumen de la versión 3 dice qué cambió: sin garantía y sin reembolsos');
select ok(not has_table_privilege('anon', 'public.terms_acceptances', 'SELECT')
          and not has_table_privilege('anon', 'public.terms_versions', 'SELECT'),
  '1.4 anon no lee versiones ni aceptaciones');
select ok(not has_any_column_privilege('authenticated', 'public.terms_acceptances', 'UPDATE')
          and not has_table_privilege('authenticated', 'public.terms_acceptances', 'DELETE'),
  '1.5 authenticated no tiene UPDATE ni DELETE sobre las aceptaciones');
select ok(has_column_privilege('authenticated', 'public.terms_acceptances', 'terms_version', 'INSERT')
          and not has_column_privilege('authenticated', 'public.terms_acceptances', 'user_id', 'INSERT')
          and not has_column_privilege('authenticated', 'public.terms_acceptances', 'accepted_at', 'INSERT'),
  '1.6 al insertar solo se elige la versión: el usuario y la fecha los pone la base');
select ok(not has_table_privilege('authenticated', 'public.terms_versions', 'INSERT')
          and not has_any_column_privilege('authenticated', 'public.terms_versions', 'UPDATE')
          and not has_table_privilege('authenticated', 'public.terms_versions', 'DELETE'),
  '1.7 nadie publica ni cambia versiones por la API');
select ok(not has_function_privilege('anon', 'public.get_terms_status()', 'EXECUTE')
          and not has_function_privilege('anon', 'public.accept_terms(text)', 'EXECUTE'),
  '1.8 anon no consulta ni acepta términos');
select ok(not has_function_privilege('authenticated', 'private.organization_terms_status(uuid)', 'EXECUTE')
          and not has_function_privilege('service_role', 'private.organization_terms_status(uuid)', 'EXECUTE'),
  '1.9 la aceptación del negocio solo la consulta el administrador');

-- ── 2. Primera aceptación ───────────────────────────────────────────────────
select pg_temp.login_as(:'owner_a');
select results_eq(
  'select current_version, accepted_at is null, previously_accepted from public.get_terms_status()',
  format('values (%L::text, true, false)', :'v1'),
  '2.1 sin aceptar: versión vigente, sin fecha y sin versiones anteriores');
select ok(public.accept_terms(:'v1') between now() - interval '1 minute' and now() + interval '1 minute',
  '2.2 aceptar devuelve la fecha de aceptación');
select results_eq(
  'select terms_version, user_id from public.terms_acceptances',
  format('values (%L::text, %L::uuid)', :'v1', :'owner_a'),
  '2.3 queda una fila con su usuario y la versión');
select lives_ok(format('select public.accept_terms(%L)', :'v1'), '2.4 aceptar dos veces (doble clic) no falla');
select is((select count(*)::int from public.terms_acceptances), 1, '2.5 … y no duplica la aceptación');
select ok((select accepted_at is not null from public.get_terms_status()), '2.6 el estado ya muestra la fecha');
select throws_ok(format('select public.accept_terms(%L)', '2026-01-01'), '22023', null,
  '2.7 no se acepta una versión que no es la vigente');
select throws_ok(format('select public.accept_terms(%L)', :'v0'), '22023', null,
  '2.7b ni la primera versión, que ya no es la vigente');
select throws_ok(format('select public.accept_terms(%L)', '2099-01-01'), '22023', null,
  '2.8 ni una versión inventada del futuro');

-- ── 3. Nadie la falsifica, la edita ni la borra ─────────────────────────────
select throws_ok(
  format('insert into public.terms_acceptances (user_id, terms_version) values (%L, %L)', :'member_a', :'v1'),
  '42501', null, '3.1 no se registra la aceptación de otra persona');
select throws_ok(
  format('insert into public.terms_acceptances (terms_version, accepted_at) values (%L, %L)', :'v1', '2020-01-01'),
  '42501', null, '3.2 ni se inventa la fecha');
select throws_ok(format('update public.terms_acceptances set accepted_at = %L', '2020-01-01'),
  '42501', null, '3.3 la persona no edita su aceptación');
select throws_ok('delete from public.terms_acceptances', '42501', null, '3.4 ni la borra');
select pg_temp.logout();

select pg_temp.login_as(:'member_a');
select throws_ok(
  format('insert into public.terms_acceptances (terms_version) values (%L)', '2026-01-01'),
  '42501', null, '3.5 un insert directo solo acepta la versión vigente');
select lives_ok(format('insert into public.terms_acceptances (terms_version) values (%L)', :'v1'),
  '3.6 un insert directo de la versión vigente es una aceptación válida');
select is((select user_id from public.terms_acceptances), :'member_a'::uuid,
  '3.7 … a su nombre, aunque no lo indique');
select pg_temp.logout();

select throws_ok(
  format('update public.terms_acceptances set accepted_at = %L where user_id = %L', '2020-01-01', :'owner_a'),
  '42501', null, '3.8 ni el administrador edita una aceptación (trigger)');
select throws_ok(format('delete from public.terms_acceptances where user_id = %L', :'owner_a'),
  '42501', null, '3.9 ni la borra directamente');
select is((select count(*)::int from public.terms_acceptances where user_id in (:'owner_a', :'member_a')), 2,
  '3.10 siguen las 2 aceptaciones');

-- ── 4. Cada quien ve solo lo suyo ───────────────────────────────────────────
select pg_temp.login_as(:'admin_a');
select is((select count(*)::int from public.terms_acceptances), 0,
  '4.1 el admin del mismo negocio no ve las aceptaciones del owner ni del member');
select results_eq('select accepted_at is null, previously_accepted from public.get_terms_status()',
  'values (true, false)', '4.2 su propio estado: sin aceptar');
select pg_temp.login_as(:'owner_b');
select is((select count(*)::int from public.terms_acceptances), 0, '4.3 el owner de otro negocio tampoco');
select pg_temp.login_as(:'owner_a');
select is((select count(*)::int from public.terms_acceptances), 1, '4.4 el owner ve solo la suya');
select pg_temp.logout();

-- ── 5. La aceptación del owner cuenta como la del negocio ───────────────────
select results_eq(
  format('select owner_email, current_version, accepted_at is not null from private.organization_terms_status(%L)', :'org_a'),
  format('values (%L::text, %L::text, true)', 'test.owner.a@example.com', :'v1'),
  '5.1 Org A: su owner aceptó la versión vigente');
select results_eq(
  format('select owner_email, accepted_at is null from private.organization_terms_status(%L)', :'org_b'),
  format('values (%L::text, true)', 'test.owner.b@example.com'),
  '5.2 Org B: su owner todavía no');
select pg_temp.login_as(:'owner_a');
select throws_ok(format('select * from private.organization_terms_status(%L)', :'org_a'),
  '42501', null, '5.3 desde la API no se consulta');
select pg_temp.logout();

-- ── 5B. Quien aceptó la versión 2 tiene que aceptar la 3 ────────────────────
-- La aceptación de la versión 2 se registra como quedó en producción (antes de publicar la 3).
insert into public.terms_acceptances (user_id, terms_version, accepted_at)
values (:'outsider', :'v_prev', '2026-11-20 10:00:00-06');
select pg_temp.login_as(:'outsider');
select results_eq(
  'select current_version, accepted_at is null, previously_accepted from public.get_terms_status()',
  format('values (%L::text, true, true)', :'v1'),
  '5B.1 con la versión 2 aceptada, la 3 está pendiente (y se sabe que aceptó una anterior)');
select throws_ok(format('select public.accept_terms(%L)', :'v_prev'), '22023', null,
  '5B.2 la versión 2 ya no se puede aceptar');
select lives_ok(format('select public.accept_terms(%L)', :'v1'), '5B.3 acepta la 3');
select ok((select accepted_at is not null from public.get_terms_status()), '5B.4 y su estado queda al corriente');
select is((select array_agg(terms_version order by terms_version) from public.terms_acceptances),
  array[:'v_prev', :'v1']::text[], '5B.5 se conservan las dos aceptaciones, cada una con su versión');
select pg_temp.logout();

-- ── 6. Cambio de versión ────────────────────────────────────────────────────
insert into public.terms_versions (version, summary) values (:'v2', 'Prueba: cambian los precios.');
select pg_temp.login_as(:'owner_a');
select results_eq(
  'select current_version, summary, accepted_at is null, previously_accepted from public.get_terms_status()',
  format('values (%L::text, %L::text, true, true)', :'v2', 'Prueba: cambian los precios.'),
  '6.1 con una versión nueva: hay que aceptarla otra vez (y se sabe que ya aceptó una anterior)');
select throws_ok(format('select public.accept_terms(%L)', :'v1'), '22023', null,
  '6.2 la versión anterior ya no se puede aceptar');
select lives_ok(format('select public.accept_terms(%L)', :'v2'), '6.3 la nueva sí');
select is((select array_agg(terms_version order by terms_version) from public.terms_acceptances),
  array[:'v1', :'v2']::text[], '6.4 se conservan las dos aceptaciones, cada una con su versión');
select pg_temp.logout();
select throws_ok(format('delete from public.terms_versions where version = %L', :'v1'),
  '23503', null, '6.5 una versión aceptada no se puede borrar del catálogo');

-- ── 7. Las aceptaciones se van con la cuenta (cancelación ARCO) ─────────────
-- Una cuenta sin negocios acepta y se borra con el procedimiento de siempre.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data,
                        raw_user_meta_data, created_at, updated_at)
values ('fddddddd-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated',
        'authenticated', 'test.terms.delete@example.com', now(), '{"provider":"email","providers":["email"]}',
        '{"full_name":"Cuenta a borrar"}', now(), now());
select pg_temp.login_as('fddddddd-0000-4000-8000-000000000001');
select public.accept_terms(:'v2');
select pg_temp.logout();
select lives_ok($$select * from private.delete_account('test.terms.delete@example.com', 0, 'service_ended')$$,
  '7.1 private.delete_account borra una cuenta que aceptó los términos (motivo: terminó el servicio)');
select is((select reason from public.account_deletions order by id desc limit 1), 'service_ended',
  '7.1b la cancelación queda registrada con el motivo "terminó el servicio"');
select is((select count(*)::int from public.terms_acceptances where user_id = 'fddddddd-0000-4000-8000-000000000001'),
  0, '7.2 y su aceptación desaparece con ella');
-- "Delete user" del panel con una cuenta que no es dueña (el member de la Org A, que aceptó en 3.6).
select lives_ok(format('delete from auth.users where id = %L', :'member_a'),
  '7.3 borrar la cuenta desde el panel también se lleva su aceptación (en cascada)');
select is((select count(*)::int from public.terms_acceptances where user_id = :'member_a'), 0,
  '7.4 sin dejar su id');
select is((select count(*)::int from public.terms_acceptances where user_id = :'owner_a'), 2,
  '7.5 las aceptaciones de las demás cuentas no se tocan');

select * from finish();
rollback;
