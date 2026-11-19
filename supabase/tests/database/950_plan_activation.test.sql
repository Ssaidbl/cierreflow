-- Ningún plan se activa desde el navegador (docs/PROMPT-ORIGINAL.md §10; worker/integrations/payments.ts).
-- La suscripción y el catálogo de planes no tienen privilegios de escritura para los roles de la API, y
-- ninguna función que puedan ejecutar escribe en organization_subscriptions, salvo create_organization (que
-- solo pone el plan gratuito al crear el negocio).
begin;
\ir _fixtures.psql

select plan(15);

-- ── 1. Privilegios ──────────────────────────────────────────────────────────
select ok(not has_table_privilege('authenticated', 'public.organization_subscriptions', 'INSERT')
          and not has_table_privilege('authenticated', 'public.organization_subscriptions', 'DELETE'),
  '1.1 authenticated no crea ni borra suscripciones');
select ok(not exists (select 1 from information_schema.column_privileges
                      where table_schema = 'public' and table_name = 'organization_subscriptions'
                        and grantee in ('authenticated', 'anon') and privilege_type in ('INSERT', 'UPDATE')),
  '1.2 ninguna columna de la suscripción (plan, estado, proveedor, periodo) es editable por la API');
select ok(not exists (select 1 from information_schema.column_privileges
                      where table_schema = 'public' and table_name = 'plans'
                        and grantee in ('authenticated', 'anon') and privilege_type in ('INSERT', 'UPDATE')),
  '1.3 el catálogo de planes (precios y límites) no es editable por la API');
select is(
  (select array_agg(p.proname::text order by p.proname)
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+public\.organization_subscriptions'
     and (has_function_privilege('authenticated', p.oid, 'execute')
          or has_function_privilege('anon', p.oid, 'execute'))),
  array['create_organization'],
  '1.4 de lo que la API puede ejecutar, solo create_organization escribe la suscripción');
select ok((select pg_get_functiondef('public.create_organization(text, uuid, text)'::regprocedure)
           ~ $re$where code = 'free'$re$),
  '1.5 create_organization solo asigna el plan gratuito');

-- ── 2. Intentos con la sesión del owner ─────────────────────────────────────
select id as free_plan from public.plans where code = 'free' \gset
insert into public.plans (code, name, price_monthly) values ('profesional_prueba', 'Profesional (prueba)', 2999)
returning id as paid_plan \gset

select pg_temp.login_as(:'owner_a');
select throws_ok(
  format('update public.organization_subscriptions set plan_id = %L where organization_id = %L', :'paid_plan', :'org_a'),
  '42501', null, '2.1 el owner no se cambia de plan con un update');
select throws_ok(
  format('update public.organization_subscriptions set status = %L where organization_id = %L', 'active', :'org_a'),
  '42501', null, '2.2 ni se marca como activa');
select throws_ok(
  format('update public.organization_subscriptions set current_period_end = now() + interval %L where organization_id = %L',
         '10 years', :'org_a'),
  '42501', null, '2.3 ni se alarga el periodo');
select throws_ok(
  format('update public.organization_subscriptions set provider = %L, provider_reference = %L where organization_id = %L',
         'manual', 'pagado', :'org_a'),
  '42501', null, '2.4 ni se inventa una referencia de pago');
select throws_ok(
  format('insert into public.organization_subscriptions (organization_id, plan_id) values (%L, %L)', :'org_a', :'paid_plan'),
  '42501', null, '2.5 ni se crea otra suscripción');
select throws_ok(format('delete from public.organization_subscriptions where organization_id = %L', :'org_a'),
  '42501', null, '2.6 ni se borra para volver a crearla');
select throws_ok(
  format('update public.plans set price_monthly = 0, max_members = 1000 where id = %L', :'paid_plan'),
  '42501', null, '2.7 ni se cambia el precio o los límites de un plan');
select pg_temp.logout();
select is((select plan_id from public.organization_subscriptions where organization_id = :'org_a'), :'free_plan'::uuid,
  '2.8 la Org A sigue en el plan gratuito');

-- Admin y member tampoco.
select pg_temp.login_as(:'admin_a');
select throws_ok(
  format('update public.organization_subscriptions set plan_id = %L where organization_id = %L', :'paid_plan', :'org_a'),
  '42501', null, '2.9 el admin no cambia el plan');
select pg_temp.logout();
select is((select count(*)::int from public.organization_subscriptions where plan_id = :'paid_plan'), 0,
  '2.10 nadie quedó en el plan de pago');

select * from finish();
rollback;
