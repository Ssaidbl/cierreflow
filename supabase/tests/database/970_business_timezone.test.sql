-- Zona horaria del negocio (auditoría de cumplimiento, 2026-11-18): los periodos del Inicio se cortan en la zona
-- de organization_settings.timezone (antes, siempre en la Ciudad de México). Owner y Admin la cambian en
-- Configuración → Preferencias; un member no.
begin;
\ir _fixtures.psql

select plan(14);

-- Una venta cerrada el 2026-11-01 a las 06:30 UTC:
--   Ciudad de México (UTC−6):       1 de noviembre, 00:30 → noviembre
--   Tijuana (horario de verano, UTC−7): 31 de octubre, 23:30 → octubre
insert into public.contacts (organization_id, first_name) values (:'org_a', 'Cliente Zona');
select id as contact_id from public.contacts where first_name = 'Cliente Zona' \gset
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value)
values (:'org_a', :'contact_id', :'pipeline_a', :'stage_a_won', 'Venta en el cambio de mes', 1000);
-- closed_at solo lo pone el trigger: aquí se fija a mano (igual que en 140_dashboard).
alter table public.leads disable trigger prepare_lead_row;
update public.leads set closed_at = '2026-11-01 06:30:00+00' where title = 'Venta en el cambio de mes';
alter table public.leads enable trigger prepare_lead_row;
\set now '2026-11-15 18:00:00+00'

-- ── 1. Por defecto, Ciudad de México ────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select is((select timezone from public.organization_settings where organization_id = :'org_a'),
  'America/Mexico_City', '1.1 un negocio nuevo usa la zona de la Ciudad de México');
select is((select period_start from public.dashboard_summary(:'org_a', 'this_month', :'now')),
  '2026-11-01 06:00:00+00'::timestamptz, '1.2 el mes empieza a las 00:00 de la Ciudad de México');
select is((select sales_count from public.dashboard_summary(:'org_a', 'this_month', :'now')), 1,
  '1.3 la venta cuenta en noviembre');
select is((select sales_count from public.dashboard_summary(:'org_a', 'last_month', :'now')), 0,
  '1.4 y no en octubre');

-- ── 2. Permisos para cambiarla ──────────────────────────────────────────────
select results_eq(
  format($$update public.organization_settings set timezone = 'America/Cancun' where organization_id = %L returning 1$$, :'org_a'),
  $$select 1 where false$$,
  '2.1 un member no cambia la zona (la RLS no le deja la fila)');
select pg_temp.login_as(:'owner_b');
select results_eq(
  format($$update public.organization_settings set timezone = 'America/Cancun' where organization_id = %L returning 1$$, :'org_a'),
  $$select 1 where false$$,
  '2.2 el owner de otro negocio tampoco');
select pg_temp.login_as(:'admin_a');
select throws_ok(
  format($$update public.organization_settings set timezone = 'America/Atlantida' where organization_id = %L$$, :'org_a'),
  '22023', 'La zona horaria "America/Atlantida" no existe.', '2.3 una zona que no existe se rechaza');
select lives_ok(
  format($$update public.organization_settings set timezone = 'America/Tijuana', follow_up_default_days = 5 where organization_id = %L$$, :'org_a'),
  '2.4 el admin la cambia, junto con los días para el próximo seguimiento');
select throws_ok(
  format($$update public.organization_settings set follow_up_default_days = 400 where organization_id = %L$$, :'org_a'),
  '23514', null, '2.5 los días para el seguimiento tienen un máximo (365)');

-- ── 3. El Inicio usa la zona del negocio ────────────────────────────────────
select pg_temp.login_as(:'member_a');
select is((select period_start from public.dashboard_summary(:'org_a', 'this_month', :'now')),
  '2026-11-01 07:00:00+00'::timestamptz, '3.1 con Tijuana, el mes empieza a las 00:00 de Tijuana');
select is((select sales_count from public.dashboard_summary(:'org_a', 'this_month', :'now')), 0,
  '3.2 la venta ya no cuenta en noviembre');
select is((select sales_count from public.dashboard_summary(:'org_a', 'last_month', :'now')), 1,
  '3.3 cuenta en octubre, como lo vio el negocio');
select is((select period_end from public.dashboard_summary(:'org_a', 'last_90_days', :'now')),
  '2026-11-16 08:00:00+00'::timestamptz, '3.4 los 90 días terminan al final de hoy en Tijuana (horario normal, UTC−8)');

-- La zona de A no cambia la de B.
select pg_temp.login_as(:'owner_b');
select is((select period_start from public.dashboard_summary(:'org_b', 'this_month', :'now')),
  '2026-11-01 06:00:00+00'::timestamptz, '3.5 el negocio B sigue en la Ciudad de México');
select pg_temp.logout();

select * from finish();
rollback;
