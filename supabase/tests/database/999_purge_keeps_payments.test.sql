-- La papelera no borra pagos: private.purge_trash se salta las oportunidades con un pago de CoDi de los últimos 5
-- años (plazo para conservar la contabilidad) y los contactos de esas oportunidades. Lo demás se borra igual que antes
-- (960_trash_and_usage_purge).
begin;
\ir _fixtures.psql

select plan(9);

-- La base pone deleted_at = now() al mandar algo a la papelera: la purga se corre 40 días después.
select now() + interval '40 days' as now \gset

insert into public.contacts (organization_id, first_name) values
  (:'org_a', 'Con pago'), (:'org_a', 'Sin pago'), (:'org_a', 'Activo');
select id as c_paid from public.contacts where first_name = 'Con pago' \gset
select id as c_plain from public.contacts where first_name = 'Sin pago' \gset
select id as c_live from public.contacts where first_name = 'Activo' \gset

insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value) values
  (:'org_a', :'c_paid', :'pipeline_a', :'stage_a_new', 'Venta pagada', 1000),
  (:'org_a', :'c_plain', :'pipeline_a', :'stage_a_new', 'Venta sin pago', 1000),
  (:'org_a', :'c_live', :'pipeline_a', :'stage_a_new', 'Pago reciente', 1000),
  (:'org_a', :'c_live', :'pipeline_a', :'stage_a_new', 'Pago de hace 6 años', 1000),
  (:'org_a', :'c_live', :'pipeline_a', :'stage_a_new', 'Sin pagos', 1000);
select id as l_paid from public.leads where title = 'Venta pagada' \gset
select id as l_recent from public.leads where title = 'Pago reciente' \gset
select id as l_old from public.leads where title = 'Pago de hace 6 años' \gset

insert into public.payment_requests (organization_id, lead_id, method, amount)
select organization_id, id, 'qr', 100 from public.leads where id in (:'l_paid', :'l_recent', :'l_old');
insert into public.payments (organization_id, lead_id, payment_request_id, provider_transaction_id, amount, paid_at)
select r.organization_id, r.lead_id, r.id, 'TX-' || r.lead_id, 100,
       case r.lead_id when :'l_old' then timestamptz :'now' - interval '6 years'
                      when :'l_recent' then timestamptz :'now' - interval '1 year'
                      else timestamptz :'now' - interval '60 days' end
from public.payment_requests r;

-- Las ventas de los contactos se cierran y todo va a la papelera.
update public.leads set stage_id = :'stage_a_won' where contact_id in (:'c_paid', :'c_plain');
update public.contacts set deleted_at = now() where id in (:'c_paid', :'c_plain');
update public.leads set deleted_at = now() where contact_id = :'c_live';

select is(private.purge_trash(:'now'), jsonb_build_object('contacts', 1, 'leads', 3),
  '1 borra el contacto sin pagos con su venta, la oportunidad sin pagos y la de un pago de hace 6 años');
select is((select array_agg(title order by title) from public.leads where contact_id in (:'c_paid', :'c_live')),
  array['Pago reciente', 'Venta pagada'],
  '2 se conservan las oportunidades con un pago de los últimos 5 años');
select is((select count(*)::int from public.contacts where id = :'c_paid'), 1,
  '3 y el contacto de una venta pagada (la oportunidad no se queda sin contacto)');
select is((select count(*)::int from public.contacts where id = :'c_plain'), 0,
  '4 un contacto sin pagos se borra como siempre');
select is((select count(*)::int from public.payments), 2, '5 los pagos recientes siguen ahí');
select is((select count(*)::int from public.payments where lead_id = :'l_old'), 0,
  '6 el pago de hace más de 5 años se borra con su oportunidad');
select is((select deleted_at is not null from public.leads where id = :'l_recent'), true,
  '7 lo conservado sigue en la papelera (no vuelve a aparecer)');
select is(private.purge_trash(:'now'), jsonb_build_object('contacts', 0, 'leads', 0),
  '8 repetirla no borra nada más');
select is(private.purge_trash(timestamptz :'now' + interval '5 years'), jsonb_build_object('contacts', 1, 'leads', 2),
  '9 pasados 5 años desde el último pago, se borran');

select * from finish();
rollback;
