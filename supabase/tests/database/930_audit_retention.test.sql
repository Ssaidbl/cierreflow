-- Bitácora a 12 meses (sesión 9B, aviso de privacidad): private.purge_audit_logs() borra los registros de
-- audit_logs con más de 12 meses y pg_cron la ejecuta todos los días. Nadie la puede llamar por la API.
begin;
\ir _fixtures.psql

select plan(14);

-- ── Estructura ──────────────────────────────────────────────────────────────
select has_extension('pg_cron', '1.1 pg_cron está instalado');
select has_function('private', 'purge_audit_logs', array['timestamp with time zone'],
  '1.2 existe private.purge_audit_logs(timestamptz)');
select ok(not (select prosecdef from pg_proc where oid = 'private.purge_audit_logs(timestamptz)'::regprocedure),
  '1.3 es security invoker (la ejecuta el dueño de la tabla desde pg_cron)');
select ok(not has_function_privilege('anon', 'private.purge_audit_logs(timestamptz)', 'execute'),
  '1.4 anon no puede ejecutarla');
select ok(not has_function_privilege('authenticated', 'private.purge_audit_logs(timestamptz)', 'execute'),
  '1.5 authenticated no puede ejecutarla');
select is((select count(*)::int from cron.job
           where jobname = 'cierreflow-purge-audit-logs'
             and command = 'select private.purge_audit_logs()'
             and schedule = '17 9 * * *' and active),
  1, '1.6 pg_cron la ejecuta todos los días a las 09:17 UTC (03:17 de CDMX)');

-- ── Comportamiento, con una fecha fija ──────────────────────────────────────
-- Registros de la Org A y la Org B: viejos (más de 12 meses), justo en el límite y recientes.
insert into public.audit_logs (organization_id, action, table_name, record_id, changes, created_at) values
  (:'org_a', 'update', 'contacts', 'viejo-a', '{}', '2025-11-17 23:59:59+00'),
  (:'org_b', 'update', 'contacts', 'viejo-b', '{}', '2024-01-01 00:00:00+00'),
  (:'org_a', 'update', 'contacts', 'limite-a', '{}', '2025-11-18 00:00:00+00'),
  (:'org_a', 'update', 'contacts', 'reciente-a', '{}', '2026-06-01 00:00:00+00'),
  (:'org_b', 'update', 'contacts', 'reciente-b', '{}', '2026-11-17 00:00:00+00');
select count(*)::int as usage_before from public.usage_events \gset
select count(*)::int as contacts_before from public.contacts \gset

select is(private.purge_audit_logs('2026-11-18 00:00:00+00'), 2,
  '2.1 devuelve cuántos registros borró (los 2 con más de 12 meses)');
select is((select count(*)::int from public.audit_logs where record_id in ('viejo-a', 'viejo-b')), 0,
  '2.2 los de más de 12 meses ya no existen (de cualquier negocio)');
select is((select count(*)::int from public.audit_logs where record_id = 'limite-a'), 1,
  '2.3 el que cumple exactamente 12 meses se conserva');
select is((select count(*)::int from public.audit_logs where record_id in ('reciente-a', 'reciente-b')), 2,
  '2.4 los recientes se conservan');
select is((select count(*)::int from public.usage_events), :usage_before,
  '2.5 no toca usage_events');
select is((select count(*)::int from public.contacts), :contacts_before, '2.6 no toca otros datos');
select is(private.purge_audit_logs('2026-11-18 00:00:00+00'), 0, '2.7 repetirla no borra nada más');

-- ── Por la API no se puede llamar ───────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'owner_a', 'role', 'authenticated')::text, true);
select throws_ok('select private.purge_audit_logs()', '42501', null,
  '3.1 ni el owner de un negocio puede ejecutarla');
reset role;

select * from finish();
rollback;
