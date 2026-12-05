-- Anticipos sin pagar en el Inicio (public.unpaid_charges): oportunidades abiertas cuyo último cobro ENVIADO al
-- cliente venció o el banco lo rechazó, sin un pago después. Lo demás (borradores que nunca salieron, cobros en
-- curso, oportunidades cerradas o en la papelera, otro negocio) no aparece.
begin;
\ir _fixtures.psql

select plan(10);

insert into public.contacts (organization_id, first_name, phone, created_by) values
  (:'org_a', 'Ana', '+525511110001', :'member_a'),
  (:'org_b', 'Carla', '+525511110002', :'owner_b');
select id as contact_ana from public.contacts where first_name = 'Ana' \gset
select id as contact_carla from public.contacts where first_name = 'Carla' \gset

insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, created_by)
select :'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', t, 1000, :'member_a'
from unnest(array['Vencido', 'Rechazado', 'Pagado después', 'Borrador', 'En curso', 'Ganado', 'Papelera']) t;
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, created_by) values
  (:'org_b', :'contact_carla', :'pipeline_b', :'stage_b_new', 'Vencido B', 1000, :'owner_b');

-- (oportunidad, estado, enviado, vence). Los pagados llevan paid_at (lo exige la tabla).
insert into public.payment_requests (organization_id, lead_id, method, amount, status, sent_at, expires_at, paid_at, created_by)
select l.organization_id, l.id, 'push', r.amount, r.status,
       case when r.sent then r.expires_at - interval '10 minutes' end, r.expires_at,
       case when r.status = 'paid' then r.expires_at end, l.created_by
from (values
  ('Vencido', 250.00, 'expired', true, now() - interval '2 hours'),
  ('Rechazado', 300.00, 'failed', true, now() - interval '1 hour'),
  ('Pagado después', 100.00, 'expired', true, now() - interval '3 hours'),
  ('Pagado después', 100.00, 'paid', true, now() - interval '2 hours'),
  ('Borrador', 100.00, 'expired', false, now() - interval '1 hour'),
  ('En curso', 100.00, 'expired', true, now() - interval '1 hour'),
  ('En curso', 100.00, 'pending', true, now() + interval '5 minutes'),
  ('Ganado', 100.00, 'expired', true, now() - interval '1 hour'),
  ('Papelera', 100.00, 'expired', true, now() - interval '1 hour'),
  ('Vencido B', 75.00, 'expired', true, now() - interval '1 hour')
) as r(title, amount, status, sent, expires_at)
join public.leads l on l.title = r.title;

update public.leads set stage_id = :'stage_a_won' where title = 'Ganado';
update public.leads set deleted_at = now() where title = 'Papelera';

select ok(not has_function_privilege('anon', 'public.unpaid_charges(uuid)', 'EXECUTE')
          and (select not prosecdef from pg_proc where proname = 'unpaid_charges'),
  '1 anon no la ejecuta y es invoker (pasa por la RLS de quien consulta)');

select pg_temp.login_as(:'member_a');
select results_eq(
  format($$select lead_title, contact_name, contact_phone, amount, status from public.unpaid_charges(%L)$$, :'org_a'),
  $$values ('Rechazado'::text, 'Ana'::text, '+525511110001'::text, 300.00::numeric, 'failed'::text),
           ('Vencido', 'Ana', '+525511110001', 250.00, 'expired')$$,
  '2 member_a ve los cobros vencidos o rechazados, el más reciente primero');
select is((select count(*)::int from public.unpaid_charges(:'org_a') where lead_title = 'Pagado después'), 0,
  '3 un cobro vencido que después se pagó no aparece');
select is((select count(*)::int from public.unpaid_charges(:'org_a') where lead_title = 'Borrador'), 0,
  '4 un borrador que nunca salió al cliente no aparece');
select is((select count(*)::int from public.unpaid_charges(:'org_a') where lead_title = 'En curso'), 0,
  '5 si ya hay un cobro nuevo en curso, el vencido no aparece');
select is((select count(*)::int from public.unpaid_charges(:'org_a') where lead_title in ('Ganado', 'Papelera')), 0,
  '6 oportunidades cerradas o en la papelera no aparecen');
select is((select count(*)::int from public.unpaid_charges(:'org_a') where lead_title = 'Vencido B'), 0,
  '7 no aparecen cobros de otro negocio');
select is((select expired_at from public.unpaid_charges(:'org_a') where lead_title = 'Vencido'),
  (select expires_at from public.payment_requests r join public.leads l on l.id = r.lead_id where l.title = 'Vencido'),
  '8 devuelve cuándo venció');

select pg_temp.login_as(:'owner_b');
select is((select array_agg(lead_title) from public.unpaid_charges(:'org_b')), array['Vencido B'],
  '9 la Org B ve solo los suyos');

select pg_temp.login_as(:'outsider');
select throws_ok(format($$select * from public.unpaid_charges(%L)$$, :'org_a'),
  '42501', 'No tienes acceso a este negocio.', '10 quien no es miembro no los ve');

select * from finish();
rollback;
