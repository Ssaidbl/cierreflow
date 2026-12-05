-- Dinero cobrado con CoDi en el Inicio (dashboard_summary.collected_amount / collected_count).
-- Solo cuentan pagos confirmados por el banco (public.payments), dentro del periodo, de oportunidades fuera de la
-- papelera y del negocio de quien consulta.
begin;
\ir _fixtures.psql

select plan(9);

\set now '2026-12-15 18:00:00+00'

insert into public.contacts (organization_id, first_name, created_by) values
  (:'org_a', 'Ana', :'member_a'),
  (:'org_b', 'Carla', :'owner_b');
select id as contact_ana from public.contacts where first_name = 'Ana' \gset
select id as contact_carla from public.contacts where first_name = 'Carla' \gset

insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, created_by) values
  (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', 'Hojalatería A', 1000, :'member_a'),
  (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', 'Pintura A', 1000, :'member_a'),
  (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', 'Borrada A', 1000, :'member_a'),
  (:'org_b', :'contact_carla', :'pipeline_b', :'stage_b_new', 'Servicio B', 1000, :'owner_b');
select id as lead_a from public.leads where title = 'Hojalatería A' \gset
select id as lead_a2 from public.leads where title = 'Pintura A' \gset
select id as lead_a3 from public.leads where title = 'Borrada A' \gset
select id as lead_b from public.leads where title = 'Servicio B' \gset

-- Una solicitud por oportunidad; los pagos los escribe apply_pey_payment en la vida real (aquí, postgres).
insert into public.payment_requests (organization_id, lead_id, method, amount, created_by)
select organization_id, id, 'qr', 500, created_by from public.leads
where id in (:'lead_a', :'lead_a2', :'lead_a3', :'lead_b');

insert into public.payments (organization_id, lead_id, payment_request_id, provider_transaction_id, amount, paid_at)
select r.organization_id, r.lead_id, r.id, p.tx, p.amount, p.paid_at::timestamptz
from (values
  (:'lead_a', 'TX-A1', 100.50, '2026-12-02 18:00:00+00'),
  (:'lead_a', 'TX-A2', 50.00, '2026-12-14 18:00:00+00'),
  -- 30 de noviembre a las 23:00 en la Ciudad de México: todavía es el mes anterior.
  (:'lead_a2', 'TX-A3', 200.00, '2026-12-01 05:00:00+00'),
  (:'lead_a3', 'TX-A4', 999.00, '2026-12-03 18:00:00+00'),
  (:'lead_b', 'TX-B1', 75.00, '2026-12-03 18:00:00+00')
) as p(lead_id, tx, amount, paid_at)
join public.payment_requests r on r.lead_id = p.lead_id::uuid;

update public.leads set deleted_at = now() where id = :'lead_a3';

select pg_temp.login_as(:'owner_a');
select is((select collected_amount from public.dashboard_summary(:'org_a', 'this_month', :'now')), 150.50::numeric,
  '1 el owner ve lo cobrado este mes (sin el pago del mes anterior ni el de la papelera)');
select is((select collected_count from public.dashboard_summary(:'org_a', 'this_month', :'now')), 2,
  '2 y cuántos pagos fueron');
select is((select collected_amount from public.dashboard_summary(:'org_a', 'last_month', :'now')), 200.00::numeric,
  '3 el mes se corta en la zona horaria del negocio');
select is((select collected_amount from public.dashboard_summary(:'org_a', 'last_90_days', :'now')), 350.50::numeric,
  '4 los últimos 90 días suman todo lo visible');
select is((select sales_amount from public.dashboard_summary(:'org_a', 'this_month', :'now')), 0::numeric,
  '5 un anticipo cobrado no es una venta registrada');

select pg_temp.login_as(:'member_a');
select is((select collected_amount from public.dashboard_summary(:'org_a', 'this_month', :'now')), 150.50::numeric,
  '6 member_a ve el mismo total');

select pg_temp.login_as(:'owner_b');
select is((select collected_amount from public.dashboard_summary(:'org_b', 'this_month', :'now')), 75.00::numeric,
  '7 la Org B solo ve sus pagos');
select is((select collected_amount from public.dashboard_summary(:'org_b', 'last_month', :'now')), 0::numeric,
  '8 sin pagos el total es 0, no nulo');

select pg_temp.login_as(:'outsider');
select throws_ok(format($$select * from public.dashboard_summary(%L, 'this_month', %L)$$, :'org_a', :'now'),
  '42501', 'No tienes acceso a este negocio.', '9 quien no es miembro no ve lo cobrado');

select * from finish();
rollback;
