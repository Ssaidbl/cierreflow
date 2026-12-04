-- Cobro del anticipo con CoDi (pey): solicitudes de cobro, pagos y avisos del proveedor. Hackatón, 2026-12.
-- docs/DATABASE.md §3.23, docs/SECURITY.md §4 "payment_requests…", docs/INTEGRATIONS.md §2.7.
--   1. Privilegios: nadie marca un pago como pagado desde el navegador (mismo criterio que la prueba 950).
--   2. Borradores: quién los crea, los ve y los borra; aislamiento entre negocios.
--   3. Aplicar un pago (solo la llave secreta): una sola vez, con actividad y cambio de etapa.
--   4. Avisos repetidos, de otro negocio o con otro monto no cambian nada.
--   5. El historial de pagos no se falsifica.
--   6. Solicitudes vencidas y pagos tardíos.
begin;
\ir _fixtures.psql

select plan(63);

-- ── Preparación ─────────────────────────────────────────────────────────────
insert into public.contacts (organization_id, first_name, created_by) values
  (:'org_a', 'Ana', :'member_a'),
  (:'org_b', 'Carla', :'owner_b');
select id as contact_ana from public.contacts where first_name = 'Ana' \gset
select id as contact_carla from public.contacts where first_name = 'Carla' \gset

-- El embudo de la Org A tiene la etapa «Autorizado» (plantilla de taller); el de la Org B no.
select pg_temp.login_as(:'owner_a');
select public.add_pipeline_stage(:'pipeline_a', 'Autorizado') as stage_a_authorized \gset
select pg_temp.logout();

insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, created_by) values
  (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', 'Hojalatería A', 1000, :'member_a'),
  (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', 'Pintura A', 500, :'member_a'),
  (:'org_b', :'contact_carla', :'pipeline_b', :'stage_b_new', 'Servicio B', 800, :'owner_b');
select id as lead_a from public.leads where title = 'Hojalatería A' \gset
select id as lead_a2 from public.leads where title = 'Pintura A' \gset
select id as lead_b from public.leads where title = 'Servicio B' \gset

create function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  perform set_config('role', 'service_role', true);
end $$;
grant execute on function pg_temp.as_service() to anon, authenticated, service_role;
grant execute on function pg_temp.logout() to service_role;

-- ── 1. Privilegios ──────────────────────────────────────────────────────────
select ok(not exists (select 1 from information_schema.column_privileges
                      where table_schema = 'public' and table_name = 'payment_requests'
                        and grantee in ('authenticated', 'anon') and privilege_type = 'UPDATE'),
  '1.1 ninguna columna de una solicitud de cobro (estado, monto, referencia) es editable por la API');
select is(
  (select array_agg(column_name::text order by column_name) from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'payment_requests'
     and grantee = 'authenticated' and privilege_type = 'INSERT'),
  array['amount', 'lead_id', 'method', 'organization_id'],
  '1.2 al crear el borrador la API solo escribe negocio, oportunidad, método y monto');
select ok(not exists (select 1 from information_schema.column_privileges
                      where table_schema = 'public' and table_name = 'payments'
                        and grantee in ('authenticated', 'anon') and privilege_type in ('INSERT', 'UPDATE'))
          and not has_table_privilege('authenticated', 'public.payments', 'DELETE'),
  '1.3 la API no crea, edita ni borra pagos');
select ok(not has_table_privilege('authenticated', 'public.payment_webhook_events', 'SELECT')
          and not has_any_column_privilege('authenticated', 'public.payment_webhook_events', 'INSERT')
          and not has_any_column_privilege('authenticated', 'public.payment_webhook_events', 'UPDATE')
          and not has_table_privilege('authenticated', 'public.payment_webhook_events', 'DELETE'),
  '1.4 la API no ve ni toca el registro de avisos del proveedor');
select ok(not has_function_privilege('authenticated', 'public.apply_pey_payment(text, text, uuid, uuid, text, numeric, timestamptz, text)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.apply_pey_payment(text, text, uuid, uuid, text, numeric, timestamptz, text)', 'EXECUTE')
          and has_function_privilege('service_role', 'public.apply_pey_payment(text, text, uuid, uuid, text, numeric, timestamptz, text)', 'EXECUTE'),
  '1.5 solo la llave secreta ejecuta apply_pey_payment');
select is(
  (select array_agg(p.proname::text order by p.proname)
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+public\.(payments|payment_requests)'
     and (has_function_privilege('authenticated', p.oid, 'execute')
          or has_function_privilege('anon', p.oid, 'execute'))),
  null, '1.6 ninguna función que la API pueda ejecutar escribe pagos ni solicitudes');
select ok((select not prosecdef from pg_proc where proname = 'apply_pey_payment'),
  '1.7 apply_pey_payment es invoker (no necesita security definer)');
select is((select is_nullable::text from information_schema.columns
           where table_schema = 'public' and table_name = 'payment_webhook_events' and column_name = 'organization_id'),
  'NO', '1.8 un aviso guardado siempre pertenece a un negocio (organization_id not null)');

-- ── 2. Borradores ───────────────────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select lives_ok(format($$insert into public.payment_requests (organization_id, lead_id, method, amount)
                         values (%L, %L, 'push', 250.50)$$, :'org_a', :'lead_a'),
  '2.1 member_a prepara un cobro en su negocio');
select results_eq(format($$select status, created_by, amount, provider, expires_at > now(), sent_at
                           from public.payment_requests where lead_id = %L$$, :'lead_a'),
  format($$values ('draft'::text, %L::uuid, 250.50::numeric, 'pey'::text, true, null::timestamptz)$$, :'member_a'),
  '2.2 nace como borrador, con autor y vigencia puestos por la base');
select throws_ok(format($$insert into public.payment_requests (organization_id, lead_id, method, amount)
                          values (%L, %L, 'qr', 10)$$, :'org_a', :'lead_a'),
  '23505', null, '2.3 una oportunidad solo tiene un cobro en curso a la vez');
select throws_ok(format($$insert into public.payment_requests (organization_id, lead_id, method, amount)
                          values (%L, %L, 'qr', 500.01)$$, :'org_a', :'lead_a2'),
  'P0001', 'El anticipo no puede ser mayor que el valor de la oportunidad.',
  '2.4 el anticipo no supera el valor de la oportunidad');
select throws_ok(format($$insert into public.payment_requests (organization_id, lead_id, method, amount)
                          values (%L, %L, 'qr', 0)$$, :'org_a', :'lead_a2'),
  '23514', null, '2.5 el monto es mayor que cero');
select throws_ok(format($$insert into public.payment_requests (organization_id, lead_id, method, amount, status)
                          values (%L, %L, 'qr', 10, 'paid')$$, :'org_a', :'lead_a2'),
  '42501', null, '2.6 no se puede crear una solicitud ya pagada');
select throws_ok(format($$insert into public.payment_requests (organization_id, lead_id, method, amount)
                          values (%L, %L, 'qr', 10)$$, :'org_b', :'lead_b'),
  '42501', null, '2.7 member_a no prepara cobros en la Org B');
select throws_ok(format($$insert into public.payment_requests (organization_id, lead_id, method, amount)
                          values (%L, %L, 'qr', 10)$$, :'org_a', :'lead_b'),
  '42501', null, '2.8 ni liga una oportunidad de la Org B a su negocio');
select throws_ok(format($$update public.payment_requests set status = 'paid', paid_at = now() where lead_id = %L$$, :'lead_a'),
  '42501', null, '2.9 member_a no marca su solicitud como pagada');
select throws_ok(format($$update public.payment_requests set amount = 1 where lead_id = %L$$, :'lead_a'),
  '42501', null, '2.10 ni le cambia el monto');
select is((select count(*)::int from public.payment_requests), 1, '2.11 member_a ve la solicitud de su negocio');

select pg_temp.login_as(:'owner_a');
select throws_ok(format($$update public.payment_requests set status = 'paid' where lead_id = %L$$, :'lead_a'),
  '42501', null, '2.12 el owner tampoco la marca como pagada');
select throws_ok(format($$insert into public.payments (organization_id, lead_id, payment_request_id, provider_transaction_id, amount, paid_at)
                          select organization_id, lead_id, id, 'INVENTADO', amount, now() from public.payment_requests where lead_id = %L$$, :'lead_a'),
  '42501', null, '2.13 ni inventa un pago');

select pg_temp.login_as(:'owner_b');
select is((select count(*)::int from public.payment_requests), 0, '2.14 owner_b no ve las solicitudes de la Org A');
select lives_ok(format($$delete from public.payment_requests where lead_id = %L$$, :'lead_a'),
  '2.15 su delete sobre la solicitud ajena no falla…');
select pg_temp.login_as(:'outsider');
select is((select count(*)::int from public.payment_requests), 0, '2.16 un usuario sin negocio no ve nada');
select pg_temp.login_anon();
select throws_ok('select count(*) from public.payment_requests', '42501', null, '2.17 anon no tiene acceso');
select throws_ok('select count(*) from public.payments', '42501', null, '2.18 anon tampoco ve pagos');
select pg_temp.logout();
select is((select count(*)::int from public.payment_requests where lead_id = :'lead_a'), 1,
  '2.19 …y no borró nada');

-- Un borrador se puede cancelar (borrado físico); una solicitud ya enviada, no.
select pg_temp.login_as(:'member_a');
select lives_ok(format($$insert into public.payment_requests (organization_id, lead_id, method, amount)
                         values (%L, %L, 'qr', 20)$$, :'org_a', :'lead_a2'), '2.20 otro borrador');
delete from public.payment_requests where lead_id = :'lead_a2';
select is((select count(*)::int from public.payment_requests where lead_id = :'lead_a2'), 0,
  '2.21 quien es del negocio cancela un borrador');
select pg_temp.logout();

-- Lo que hace el Worker con la llave secreta al enviar el cobro a pey.
select id as request_a from public.payment_requests where lead_id = :'lead_a' \gset
select pg_temp.as_service();
update public.payment_requests set status = 'pending', sent_at = now(), provider_reference = 'TXN-A-1',
       expires_at = now() + interval '10 minutes' where id = :'request_a';
select pg_temp.logout();

select pg_temp.login_as(:'member_a');
delete from public.payment_requests where id = :'request_a';
select pg_temp.logout();
select is((select status from public.payment_requests where id = :'request_a'), 'pending',
  '2.22 una solicitud enviada ya no se puede borrar');

-- ── 3. Aplicar el pago ──────────────────────────────────────────────────────
select pg_temp.login_as(:'owner_a');
select throws_ok(format($$select public.apply_pey_payment('evt-x', 'codi.pn.payment_received', %L, %L, 'TXN-X', 250.50, now(), null)$$,
                        :'org_a', :'request_a'),
  '42501', null, '3.1 el owner no puede aplicar un pago llamando a la función');
select pg_temp.logout();

select pg_temp.as_service();
select is(current_user::text, 'service_role', '3.1b las llamadas siguientes corren como service_role, sin privilegios de postgres');
select is(public.apply_pey_payment('evt-1', 'codi.pn.payment_received', :'org_a', :'request_a', 'TXN-A-1', 250.50,
                                   now() - interval '5 seconds', '0192191042'),
  'applied', '3.2 la llave secreta aplica el pago confirmado');
select pg_temp.logout();

select results_eq(format($$select status, paid_at is not null from public.payment_requests where id = %L$$, :'request_a'),
  $$values ('paid'::text, true)$$, '3.3 la solicitud queda pagada');
select results_eq(format($$select amount, provider_transaction_id, tracking_key, lead_id from public.payments where payment_request_id = %L$$, :'request_a'),
  format($$values (250.50::numeric, 'TXN-A-1'::text, '0192191042'::text, %L::uuid)$$, :'lead_a'),
  '3.4 hay un pago con el monto, la transacción y la clave de rastreo');
select is((select stage_id from public.leads where id = :'lead_a'), :'stage_a_authorized'::uuid,
  '3.5 la oportunidad pasa a «Autorizado»');
select is((select status from public.leads where id = :'lead_a'), 'open',
  '3.6 y sigue abierta: un anticipo no es una venta registrada');
select results_eq(format($$select count(*)::int, min(metadata ->> 'amount'), min(created_by::text)
                           from public.activities where lead_id = %L and type = 'payment'$$, :'lead_a'),
  $$values (1, '250.50'::text, null::text)$$, '3.7 una actividad de pago en el historial, sin autor (sistema)');
select is((select count(*)::int from public.activities where lead_id = :'lead_a' and type = 'stage_change'), 1,
  '3.8 y un solo cambio de etapa');

-- ── 4. Repetidos, ajenos y con otro monto ───────────────────────────────────
select pg_temp.as_service();
select is(public.apply_pey_payment('evt-1', 'codi.pn.payment_received', :'org_a', :'request_a', 'TXN-A-1', 250.50, now(), null),
  'duplicate', '4.1 el mismo aviso repetido no se vuelve a aplicar');
select is(public.apply_pey_payment('evt-2', 'codi.pn.payment_received', :'org_a', :'request_a', 'TXN-A-1', 250.50, now(), null),
  'duplicate', '4.2 la misma transacción con otro id de aviso tampoco');
select is(public.apply_pey_payment('evt-3', 'codi.pn.payment_received', :'org_b', :'request_a', 'TXN-A-9', 250.50, now(), null),
  'unknown_request', '4.3 un aviso que dice ser de la Org B para una solicitud de la Org A no liga');
select is(public.apply_pey_payment('evt-4', 'codi.pn.payment_received', :'org_a', gen_random_uuid(), 'TXN-A-8', 250.50, now(), null),
  'unknown_request', '4.4 una solicitud inexistente tampoco');
select is(public.apply_pey_payment('evt-5', 'codi.pn.payment_received', :'org_a', :'request_a', 'TXN-A-7', 1, now(), null),
  'ignored', '4.5 un monto distinto al solicitado se ignora');
select pg_temp.logout();
select is((select count(*)::int from public.payments), 1, '4.6 sigue habiendo un solo pago');
select is((select count(*)::int from public.activities where type = 'payment'), 1, '4.7 y una sola actividad de pago');
select results_eq($$select event_id, status, organization_id is not null from public.payment_webhook_events order by event_id$$,
  $$values ('evt-1'::text, 'processed'::text, true), ('evt-2', 'processed', true), ('evt-5', 'ignored', true)$$,
  '4.8 solo se guardan los avisos que ligan con una solicitud; los que no, no dejan fila sin negocio');
select is((select count(*)::int from public.payments where organization_id = :'org_b'), 0,
  '4.9 nada se escribió en la Org B');

-- Un QR se puede pagar más de una vez: el segundo pago se registra, sin mover de nuevo la oportunidad.
select pg_temp.as_service();
select is(public.apply_pey_payment('evt-6', 'codi.qr.payment_received', :'org_a', :'request_a', 'TXN-A-2', 250.50, now(), null),
  'applied', '4.10 otra transacción real de la misma solicitud se registra');
select pg_temp.logout();
select results_eq(format($$select (select count(*)::int from public.payments where payment_request_id = %L),
                                  (select count(*)::int from public.activities where lead_id = %L and type = 'stage_change')$$,
                         :'request_a', :'lead_a'),
  $$values (2, 1)$$, '4.11 dos pagos, un solo cambio de etapa');

-- ── 5. El historial no se falsifica ─────────────────────────────────────────
select pg_temp.login_as(:'owner_a');
select throws_ok(format($$insert into public.activities (organization_id, lead_id, type, body) values (%L, %L, 'payment', 'Pagado')$$,
                        :'org_a', :'lead_a2'),
  '42501', null, '5.1 nadie inserta una actividad de pago a mano');
delete from public.activities where type = 'payment';
update public.activities set body = 'editado' where type = 'payment';
select pg_temp.logout();
select is((select count(*)::int from public.activities where type = 'payment' and body is distinct from 'editado'), 2,
  '5.2 ni el owner borra o edita las actividades de pago');
select pg_temp.login_as(:'owner_b');
select is((select count(*)::int from public.payments), 0, '5.3 owner_b no ve los pagos de la Org A');
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.payments), 2, '5.4 member_a ve los pagos de su negocio');
select pg_temp.logout();

-- ── 6. Vencidas y pagos tardíos ─────────────────────────────────────────────
select pg_temp.login_as(:'owner_b');
insert into public.payment_requests (organization_id, lead_id, method, amount) values (:'org_b', :'lead_b', 'qr', 100);
select pg_temp.logout();
select id as request_b from public.payment_requests where lead_id = :'lead_b' \gset
update public.payment_requests set status = 'pending', sent_at = now() - interval '20 minutes',
       expires_at = now() - interval '10 minutes' where id = :'request_b';

select is(private.expire_payment_requests(), 1, '6.1 la purga marca una solicitud vencida');
select is((select status from public.payment_requests where id = :'request_b'), 'expired', '6.2 queda como vencida');
select is((select status from public.payment_requests where id = :'request_a'), 'paid', '6.3 una pagada no se toca');
select ok(not has_function_privilege('authenticated', 'private.expire_payment_requests(timestamptz)', 'EXECUTE'),
  '6.4 la API no ejecuta la purga');
select ok(exists (select 1 from cron.job where jobname = 'cierreflow-expire-payment-requests'),
  '6.5 pg_cron la tiene programada');

-- El banco confirmó tarde: el dinero llegó, así que el pago se registra aunque la solicitud ya hubiera vencido.
select pg_temp.as_service();
select is(public.apply_pey_payment('evt-b1', 'codi.qr.payment_received', :'org_b', :'request_b', 'TXN-B-1', 100, now(), null),
  'applied', '6.6 un pago tardío de una solicitud vencida se aplica');
select pg_temp.logout();
select is((select status from public.payment_requests where id = :'request_b'), 'paid', '6.7 y la deja pagada');
select is((select stage_id from public.leads where id = :'lead_b'), :'stage_b_new'::uuid,
  '6.8 sin etapa «Autorizado» en el embudo, la oportunidad no se mueve');
select is((select count(*)::int from public.activities where lead_id = :'lead_b' and type = 'payment'), 1,
  '6.9 pero el pago sí queda en su historial');

select * from finish();
rollback;
