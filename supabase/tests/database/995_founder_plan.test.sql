-- Plan Fundador y suscripción manual (2026-11-19).
-- El catálogo agrega "Fundador" con los MISMOS límites que el plan gratuito (subirlos exige antes reescribir la RLS,
-- ROADMAP.md). La suscripción guarda plan, estado, "pagado hasta" y el día en que empezó el plan. Solo el
-- administrador de CierreFlow la asigna, la renueva o la cancela, con funciones del esquema private que no se pueden
-- llamar desde la API (pnpm admin:set-plan o el Editor de SQL), y cada cambio queda en la bitácora del negocio.
-- Ningún usuario puede cambiar su plan ni sus fechas.
begin;
\ir _fixtures.psql

select plan(67);

select (now() at time zone 'America/Mexico_City')::date as today \gset
select (:'today'::date + 30) as paid_1 \gset
select (:'today'::date + 61) as paid_2 \gset
select id as free_plan from public.plans where code = 'free' \gset

-- Bitácora de la suscripción de un negocio: "acción|autor|plan|cambios" en orden.
create function pg_temp.plan_log(p_org uuid) returns text[] language sql stable as $$
  select coalesce(array_agg(concat_ws('|', a.action, coalesce(a.actor_label, '∅'), a.subject_label, a.changes::text)
                            order by a.id), '{}')
  from public.audit_logs a
  where a.organization_id = p_org and a.table_name = 'organization_subscriptions' and a.action <> 'insert'
$$;

-- ── 1. Catálogo ─────────────────────────────────────────────────────────────
select results_eq(
  $$select name, is_active, price_monthly, setup_fee, price_lock_months, price_monthly_after_lock
    from public.plans where code = 'fundador'$$,
  $$values ('Fundador'::text, true, 699.00::numeric, 990.00::numeric, 12::smallint, 799.00::numeric)$$,
  '1.1 Fundador: $699 al mes, $990 de puesta en marcha, precio fijo 12 meses y después $799');
select results_eq(
  $$select max_members, max_contacts, max_active_leads, max_pipelines from public.plans where code = 'fundador'$$,
  $$select max_members, max_contacts, max_active_leads, max_pipelines from public.plans where code = 'free'$$,
  '1.2 con los mismos límites que el plan gratuito');
select results_eq(
  $$select max_members, max_contacts, max_active_leads, max_pipelines from public.plans where code = 'fundador'$$,
  $$values (3, 500, 200, 1)$$,
  '1.3 que siguen siendo 3 personas, 500 contactos, 200 oportunidades activas y 1 embudo');
select throws_ok(
  $$update public.plans set price_lock_months = 12, price_monthly_after_lock = null where code = 'free'$$,
  '23514', null, '1.4 el precio fijo y el precio posterior van juntos');
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.plans where code in ('free', 'fundador')), 2,
  '1.5 cualquier usuario ve el catálogo (precios y límites)');
select pg_temp.logout();

-- ── 2. Columnas nuevas de la suscripción ────────────────────────────────────
select has_column('public', 'organization_subscriptions', 'paid_until', '2.1 la suscripción tiene "pagado hasta"');
select has_column('public', 'organization_subscriptions', 'plan_started_on', '2.2 y el día en que empezó el plan');
select is((select plan_started_on from public.organization_subscriptions where organization_id = :'org_a'),
  :'today'::date, '2.3 un negocio nuevo empieza su plan el día que se crea');
select is((select paid_until from public.organization_subscriptions where organization_id = :'org_a'), null,
  '2.4 el plan gratuito no tiene "pagado hasta"');
select ok(not exists (select 1 from information_schema.column_privileges
                      where table_schema = 'public' and table_name = 'organization_subscriptions'
                        and grantee in ('authenticated', 'anon') and privilege_type in ('INSERT', 'UPDATE')),
  '2.5 ninguna columna de la suscripción es editable por la API');

-- ── 3. Las funciones del administrador no se pueden llamar desde la API ─────
select is(
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname like 'admin\_%'
     and (has_function_privilege('anon', p.oid, 'EXECUTE')
          or has_function_privilege('authenticated', p.oid, 'EXECUTE')
          or has_function_privilege('service_role', p.oid, 'EXECUTE'))),
  '{}'::text[], '3.1 ningún rol de la API (ni la llave secreta) ejecuta las funciones admin_*');
select is(
  (select array_agg(p.proname::text order by p.proname)
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname like 'admin\_%'),
  array['admin_cancel_plan', 'admin_find_organizations', 'admin_set_plan'],
  '3.2 son exactamente las tres documentadas');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'private' and p.proname like 'admin\_%' and p.prosecdef),
  '3.3 son security invoker: solo funcionan con los privilegios de quien las ejecuta (el administrador)');
select ok(has_function_privilege('supabase_read_only_user', 'private.admin_find_organizations(text)', 'EXECUTE'),
  '3.3b el rol de solo lectura de Supabase (db query --remote --read-only, no es de la API) puede buscar negocios');
select ok(not has_function_privilege('supabase_read_only_user', 'private.admin_set_plan(uuid, text, date, text)', 'EXECUTE')
          and not has_function_privilege('supabase_read_only_user', 'private.admin_cancel_plan(uuid, date)', 'EXECUTE'),
  '3.3c pero no asignar ni cancelar planes');

select pg_temp.login_as(:'owner_a');
select throws_ok(format('select private.admin_set_plan(%L, %L, %L)', :'org_a', 'fundador', :'paid_1'),
  '42501', null, '3.4 el owner no se asigna el Plan Fundador');
select throws_ok(format('select private.admin_cancel_plan(%L)', :'org_a'),
  '42501', null, '3.5 ni cancela el plan');
select throws_ok($$select * from private.admin_find_organizations('Org')$$,
  '42501', null, '3.6 ni lista los negocios');
select pg_temp.login_as(:'admin_a');
select throws_ok(format('select private.admin_set_plan(%L, %L, %L)', :'org_a', 'fundador', :'paid_1'),
  '42501', null, '3.7 el admin tampoco');
select pg_temp.logout();

-- ── 4. Validaciones al asignar ──────────────────────────────────────────────
select throws_ok(format('select private.admin_set_plan(%L, %L, %L)', 'f0000000-0000-4000-8000-000000000000', 'fundador', :'paid_1'),
  'P0002', null, '4.1 negocio inexistente');
select throws_ok(format('select private.admin_set_plan(%L, %L, %L)', :'org_a', 'oro', :'paid_1'),
  '22023', null, '4.2 plan inexistente');
select throws_ok(format('select private.admin_set_plan(%L, %L, null)', :'org_a', 'fundador'),
  '22023', null, '4.3 un plan de pago necesita "pagado hasta"');
select throws_ok(format('select private.admin_set_plan(%L, %L, %L)', :'org_a', 'fundador', (:'today'::date - 1)::text),
  '22023', null, '4.4 que no puede estar en el pasado');
select throws_ok(format('select private.admin_set_plan(%L, %L, %L)', :'org_a', 'fundador', (:'today'::date + 401)::text),
  '22023', null, '4.5 ni a más de 13 meses (un año mal escrito)');
select throws_ok(format('select private.admin_set_plan(%L, %L, %L, %L)', :'org_a', 'fundador', :'paid_1', repeat('x', 201)),
  '22023', null, '4.6 la referencia del pago tiene máximo 200 caracteres');
select throws_ok(format('select private.admin_set_plan(%L, %L, %L)', :'org_a', 'fundador', :'paid_1'),
  'P0001', 'El propietario de este negocio todavía no acepta los Términos y condiciones vigentes (versión 2026-11-21.1). Pídele que entre a CierreFlow y los acepte; después repite el comando.',
  '4.7 el owner tiene que haber aceptado los términos vigentes (su aceptación es la del negocio)');
select throws_ok(format('select private.admin_set_plan(%L, %L, %L)', :'org_a', 'free', :'paid_1'),
  '22023', null, '4.8 el plan gratuito no lleva "pagado hasta"');
select is(pg_temp.plan_log(:'org_a'), '{}'::text[], '4.9 los intentos rechazados no dejan nada en la bitácora');

-- ── 5. Asignar el Plan Fundador ─────────────────────────────────────────────
select pg_temp.login_as(:'owner_a');
select public.accept_terms('2026-11-21.1');
select pg_temp.logout();

select is(
  (private.admin_set_plan(:'org_a', 'fundador', :'paid_1', ' Transferencia folio 123 ') - 'organization_id'),
  jsonb_build_object('action', 'plan_assign', 'plan', 'Fundador', 'status', 'active', 'paid_until', :'paid_1',
                     'previous', jsonb_build_object('plan', 'Gratis', 'status', 'active', 'paid_until', null)),
  '5.1 asignar devuelve el antes y el después');
select results_eq(
  format($$select p.code, s.status, s.paid_until, s.plan_started_on, s.provider, s.provider_reference, s.cancel_at
           from public.organization_subscriptions s join public.plans p on p.id = s.plan_id
           where s.organization_id = %L$$, :'org_a'),
  format($$values ('fundador'::text, 'active'::text, %L::date, %L::date, 'manual'::text, 'Transferencia folio 123'::text, null::timestamptz)$$,
         :'paid_1', :'today'),
  '5.2 la Org A queda en Fundador, activa, pagada hasta la fecha y con la referencia del pago');
select is(pg_temp.plan_log(:'org_a'),
  array[format('plan_assign|CierreFlow|Fundador|{"plan": ["Gratis", "Fundador"], "status": ["active", "active"], "paid_until": [null, "%s"]}', :'paid_1')],
  '5.3 la bitácora tiene UN registro claro (autor "CierreFlow"), sin el cambio genérico duplicado');
select is((select p.code from public.organization_subscriptions s join public.plans p on p.id = s.plan_id
           where s.organization_id = :'org_b'), 'free', '5.4 la Org B no cambia');

-- Lo que ve cada rol.
select pg_temp.login_as(:'owner_a');
select results_eq(
  format('select paid_until, plan_started_on from public.organization_subscriptions where organization_id = %L', :'org_a'),
  format('values (%L::date, %L::date)', :'paid_1', :'today'),
  '5.5 el owner ve "pagado hasta" y el inicio del plan');
select throws_ok(
  format('update public.organization_subscriptions set paid_until = %L where organization_id = %L', '2030-01-01', :'org_a'),
  '42501', null, '5.6 pero no puede alargar su fecha');
select throws_ok(
  format('update public.organization_subscriptions set plan_started_on = %L where organization_id = %L', '2030-01-01', :'org_a'),
  '42501', null, '5.7 ni mover el inicio del precio fijo');
select throws_ok(
  format('update public.organization_subscriptions set status = %L where organization_id = %L', 'active', :'org_a'),
  '42501', null, '5.8 ni cambiar el estado');
select pg_temp.login_as(:'admin_a');
select is((select paid_until from public.organization_subscriptions where organization_id = :'org_a'), :'paid_1'::date,
  '5.9 el admin también ve "pagado hasta" (para el aviso de pago vencido)');
select throws_ok(
  format('update public.organization_subscriptions set paid_until = %L where organization_id = %L', '2030-01-01', :'org_a'),
  '42501', null, '5.10 y tampoco la cambia');
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.organization_subscriptions), 0, '5.11 el member no ve la suscripción');
select throws_ok(
  format('update public.organization_subscriptions set paid_until = %L where organization_id = %L', '2030-01-01', :'org_a'),
  '42501', null, '5.12 ni la cambia');
select pg_temp.login_as(:'owner_b');
select is((select count(*)::int from public.organization_subscriptions where organization_id = :'org_a'), 0,
  '5.13 el owner de otro negocio no ve la suscripción de la Org A');
select pg_temp.logout();

-- Los límites siguen funcionando con el Plan Fundador (3 personas: la Org A ya tiene 3).
select pg_temp.login_as(:'owner_a');
select throws_ok(format('select public.create_invitation(%L, %L, %L)', :'org_a', 'cuarto@example.com', 'member'),
  'P0001', null, '5.14 con Fundador sigue el límite de 3 personas');
select pg_temp.logout();

-- ── 6. Renovar ──────────────────────────────────────────────────────────────
-- El plan empezó hace 100 días: así se ve que renovar (y reactivar) no reinicia el precio fijo. (El registro genérico
-- que deja este update en la bitácora se quita para no confundir a plan_log.)
update public.organization_subscriptions set plan_started_on = :'today'::date - 100 where organization_id = :'org_a';
delete from public.audit_logs
where organization_id = :'org_a' and table_name = 'organization_subscriptions' and action = 'update';
select is(
  (private.admin_set_plan(:'org_a', 'fundador', :'paid_2') ->> 'action'), 'plan_renew',
  '6.1 el mismo plan con otra fecha es una renovación');
select results_eq(
  format('select paid_until, plan_started_on, provider_reference from public.organization_subscriptions where organization_id = %L', :'org_a'),
  format('values (%L::date, %L::date - 100, null::text)', :'paid_2', :'today'),
  '6.2 cambia "pagado hasta"; el inicio del precio fijo no se mueve');
select is((pg_temp.plan_log(:'org_a'))[2],
  format('plan_renew|CierreFlow|Fundador|{"plan": ["Fundador", "Fundador"], "status": ["active", "active"], "paid_until": ["%s", "%s"]}', :'paid_1', :'paid_2'),
  '6.3 la renovación queda en la bitácora');

-- ── 7. Cancelar ─────────────────────────────────────────────────────────────
select is(
  (private.admin_cancel_plan(:'org_a') - 'organization_id'),
  jsonb_build_object('action', 'plan_cancel', 'plan', 'Fundador', 'service_ends_on', :'paid_2',
                     'export_until', (:'paid_2'::date + 30)::text),
  '7.1 cancelar: el servicio sigue hasta "pagado hasta" y hay 30 días más para exportar');
select results_eq(
  format('select status, cancel_at from public.organization_subscriptions where organization_id = %L', :'org_a'),
  format($$values ('canceled'::text, (%L::date + 1)::timestamp at time zone 'America/Mexico_City')$$, :'paid_2'),
  '7.2 queda cancelada, efectiva al terminar el último día pagado (hora de la Ciudad de México)');
select is((pg_temp.plan_log(:'org_a'))[3],
  format('plan_cancel|CierreFlow|Fundador|{"status": ["active", "canceled"], "paid_until": ["%s", "%s"], "service_ends_on": [null, "%s"]}', :'paid_2', :'paid_2', :'paid_2'),
  '7.3 la cancelación queda en la bitácora, con el último día de servicio');
select throws_ok(format('select private.admin_cancel_plan(%L)', :'org_a'), 'P0001', null,
  '7.4 no se cancela dos veces');
select is(
  (private.admin_set_plan(:'org_a', 'fundador', :'paid_2') ->> 'action'), 'plan_assign',
  '7.5 si vuelve a pagar, se reactiva (asignación)');
select results_eq(
  format('select status, cancel_at, plan_started_on from public.organization_subscriptions where organization_id = %L', :'org_a'),
  format($$values ('active'::text, null::timestamptz, %L::date - 100)$$, :'today'),
  '7.6 activa otra vez, sin fecha de cancelación y con el mismo inicio del precio fijo');

-- ── 8. Volver al plan gratuito y buscar negocios ────────────────────────────
select is((private.admin_set_plan(:'org_a', 'free', null) ->> 'action'), 'plan_assign', '8.1 asignar el plan gratuito');
select results_eq(
  format('select plan_id, paid_until, provider, plan_started_on from public.organization_subscriptions where organization_id = %L', :'org_a'),
  format('values (%L::uuid, null::date, null::text, %L::date)', :'free_plan', :'today'),
  '8.2 sin "pagado hasta" ni proveedor, y como cambió de plan, su plan empieza hoy');
select results_eq(
  $$select name, owner_email, plan, status, terms_accepted from private.admin_find_organizations('org a')$$,
  $$values ('Org A'::text, 'test.owner.a@example.com'::text, 'Gratis'::text, 'active'::text, true)$$,
  '8.3 buscar por nombre (sin importar mayúsculas) muestra dueño, plan y si aceptó los términos');
select results_eq(
  format('select name, terms_accepted from private.admin_find_organizations(%L)', 'test.owner.b@'),
  $$values ('Org B'::text, false)$$,
  '8.4 también por correo del dueño');
select results_eq(
  format('select name from private.admin_find_organizations(%L)', :'org_b'),
  $$values ('Org B'::text)$$,
  '8.5 y por id del negocio');

-- ── 9. Terminar antes del último día pagado (a petición del cliente; sin reembolso) ──
select is((private.admin_set_plan(:'org_a', 'fundador', :'paid_2') ->> 'action'), 'plan_assign',
  '9.1 vuelve al Plan Fundador');
select throws_ok(format('select private.admin_cancel_plan(%L, %L)', :'org_a', (:'paid_2'::date + 1)::text), '22023', null,
  '9.2 el servicio no puede terminar después del último día pagado');
select throws_ok(format('select private.admin_cancel_plan(%L, %L)', :'org_a', (:'today'::date - 1)::text), '22023', null,
  '9.3 ni antes de hoy');
select is(
  (private.admin_cancel_plan(:'org_a', :'today') - 'organization_id'),
  jsonb_build_object('action', 'plan_cancel', 'plan', 'Fundador', 'service_ends_on', :'today',
                     'export_until', (:'today'::date + 30)::text),
  '9.4 si se indica hoy, el servicio termina hoy y hay 30 días para exportar desde mañana');
select results_eq(
  format('select status, paid_until from public.organization_subscriptions where organization_id = %L', :'org_a'),
  format($$values ('canceled'::text, %L::date)$$, :'today'),
  '9.5 "pagado hasta" queda en hoy');
select is((pg_temp.plan_log(:'org_a'))[array_length(pg_temp.plan_log(:'org_a'), 1)],
  format('plan_cancel|CierreFlow|Fundador|{"status": ["active", "canceled"], "paid_until": ["%s", "%s"], "service_ends_on": [null, "%s"]}', :'paid_2', :'today', :'today'),
  '9.6 y la bitácora dice desde qué fecha y hasta cuál');
select ok(obj_description('private.admin_cancel_plan(uuid, date)'::regprocedure, 'pg_proc') !~* 'garant'
          and obj_description('private.admin_cancel_plan(uuid, date)'::regprocedure, 'pg_proc') ~ 'sin reembolso',
  '9.7 la descripción de la función ya no habla de la garantía (Términos versión 3: sin reembolsos)');

-- ── 10. Cancelar por falta de pago: los 30 días para exportar cuentan desde hoy ──
select is((private.admin_set_plan(:'org_a', 'fundador', :'paid_2') ->> 'action'), 'plan_assign',
  '10.1 vuelve al Plan Fundador');
update public.organization_subscriptions set paid_until = :'today'::date - 15 where organization_id = :'org_a';
select throws_ok(format('select private.admin_cancel_plan(%L, %L)', :'org_a', (:'today'::date + 1)::text), '22023', null,
  '10.2 con el pago vencido, el servicio no puede seguir después de hoy');
select is(
  (private.admin_cancel_plan(:'org_a') - 'organization_id'),
  jsonb_build_object('action', 'plan_cancel', 'plan', 'Fundador', 'service_ends_on', :'today',
                     'export_until', (:'today'::date + 30)::text),
  '10.3 el servicio termina hoy (no en la fecha vencida) y tiene 30 días completos para exportar');
select results_eq(
  format('select paid_until, cancel_at from public.organization_subscriptions where organization_id = %L', :'org_a'),
  format($$values (%L::date - 15, (%L::date + 1)::timestamp at time zone 'America/Mexico_City')$$, :'today', :'today'),
  '10.4 "pagado hasta" no se mueve (no pagó esos días) y la cancelación es efectiva mañana a las 00:00');

select * from finish();
rollback;
