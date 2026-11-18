-- Sesión 8: panel de Inicio. Cada número contra datos conocidos, con las definiciones de CLAUDE.md
-- ("Definiciones de negocio"), los cortes de periodo en hora de CDMX y el aislamiento entre negocios.
-- También: RFC y dirección del negocio (checks que ya existían en la base).
begin;
\ir _fixtures.psql

select plan(47);

-- "Ahora" fijo: martes 17 de noviembre de 2026, 12:00 en CDMX (UTC−6, sin horario de verano).
\set now '2026-11-17 18:00:00+00'

select id as stage_contacted from public.pipeline_stages where pipeline_id = :'pipeline_a' and name = 'Contactado' \gset
select id as stage_quote from public.pipeline_stages where pipeline_id = :'pipeline_a' and name = 'Cotización enviada' \gset
select id as stage_nego from public.pipeline_stages where pipeline_id = :'pipeline_a' and name = 'Negociación' \gset

-- ── Datos conocidos (como postgres; todo se deshace al final) ───────────────
insert into public.contacts (organization_id, first_name, created_by) values
  (:'org_a', 'Cliente Uno', :'owner_a'), (:'org_a', 'Cliente Dos', :'owner_a'), (:'org_a', 'Cliente Tres', :'owner_a');
insert into public.contacts (organization_id, first_name, created_by, deleted_at)
values (:'org_a', 'Cliente Borrado', :'owner_a', now());
select id as contact_a from public.contacts where organization_id = :'org_a' and first_name = 'Cliente Uno' \gset
insert into public.contacts (organization_id, first_name, created_by)
values (:'org_b', 'Cliente de B', :'owner_b') returning id as contact_b \gset

-- Activas (etapas abiertas). Una cotización enviada NO es venta.
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, next_follow_up_at) values
  (:'org_a', :'contact_a', :'pipeline_a', :'stage_a_new', 'L1 sin seguimiento', 1000, null),
  (:'org_a', :'contact_a', :'pipeline_a', :'stage_quote', 'L2 cotización al día', 2500, :'now'::timestamptz + interval '1 day'),
  (:'org_a', :'contact_a', :'pipeline_a', :'stage_nego', 'L3 seguimiento vencido', 4000, :'now'::timestamptz - interval '1 hour');
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, deleted_at)
values (:'org_a', :'contact_a', :'pipeline_a', :'stage_a_new', 'L4 en la papelera', 9999, now());

-- Cerradas. closed_at solo lo pone el trigger: aquí se fija a mano para probar los bordes de fecha.
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value) values
  (:'org_a', :'contact_a', :'pipeline_a', :'stage_a_won', 'W1 1-nov 00:00 CDMX', 12500),
  (:'org_a', :'contact_a', :'pipeline_a', :'stage_a_won', 'W2 31-oct 23:59:59 CDMX', 7000),
  (:'org_a', :'contact_a', :'pipeline_a', :'stage_a_won', 'W3 19-ago 00:00 CDMX', 300),
  (:'org_a', :'contact_a', :'pipeline_a', :'stage_a_won', 'W4 20-ago 00:00 CDMX', 200),
  (:'org_a', :'contact_a', :'pipeline_a', :'stage_a_won', 'W5 ganada en la papelera', 50000),
  (:'org_a', :'contact_a', :'pipeline_a', :'stage_a_lost', 'X1 perdida este mes', 800),
  (:'org_a', :'contact_a', :'pipeline_a', :'stage_a_lost', 'X2 perdida el mes pasado', 900);
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value)
values (:'org_b', :'contact_b', :'pipeline_b', :'stage_b_new', 'Oportunidad de B', 777);

alter table public.leads disable trigger prepare_lead_row;
update public.leads set closed_at = case title
    when 'W1 1-nov 00:00 CDMX' then '2026-11-01 06:00:00+00'::timestamptz
    when 'W2 31-oct 23:59:59 CDMX' then '2026-11-01 05:59:59+00'
    when 'W3 19-ago 00:00 CDMX' then '2026-08-19 06:00:00+00'
    when 'W4 20-ago 00:00 CDMX' then '2026-08-20 06:00:00+00'
    when 'W5 ganada en la papelera' then '2026-11-05 18:00:00+00'
    when 'X1 perdida este mes' then '2026-11-10 18:00:00+00'
    when 'X2 perdida el mes pasado' then '2026-10-15 18:00:00+00'
  end
where organization_id = :'org_a' and status in ('won', 'lost');
update public.leads set deleted_at = now() where title = 'W5 ganada en la papelera';
alter table public.leads enable trigger prepare_lead_row;

-- Tareas: solo la pendiente con fecha anterior a "ahora" está vencida.
insert into public.tasks (organization_id, title, due_at, status, created_by) values
  (:'org_a', 'T1 vencida hace 1 minuto', :'now'::timestamptz - interval '1 minute', 'pending', :'owner_a'),
  (:'org_a', 'T2 vence en 1 minuto', :'now'::timestamptz + interval '1 minute', 'pending', :'owner_a'),
  (:'org_a', 'T3 completada', :'now'::timestamptz - interval '2 days', 'done', :'owner_a'),
  (:'org_a', 'T4 sin fecha', null, 'pending', :'owner_a'),
  (:'org_a', 'T5 cancelada', :'now'::timestamptz - interval '2 days', 'cancelled', :'owner_a'),
  (:'org_b', 'Tarea vencida de B', :'now'::timestamptz - interval '1 day', 'pending', :'owner_b');

-- Actividad reciente (fechas reales: occurred_at no puede ser futura).
insert into public.activities (organization_id, contact_id, type, body, occurred_at, created_by)
values (:'org_a', :'contact_a', 'note', 'Nota más reciente de A', now() - interval '1 hour', :'admin_a');
insert into public.activities (organization_id, lead_id, type, body, occurred_at, created_by)
select :'org_a', id, 'call', 'Llamada sobre L1', now() - interval '2 hours', :'member_a'
from public.leads where title = 'L1 sin seguimiento';
insert into public.activities (organization_id, contact_id, type, body, occurred_at, created_by)
values (:'org_b', :'contact_b', 'note', 'Nota privada de B', now() - interval '30 minutes', :'owner_b');

-- ════════════════════════════════════════════════════════════════════════════
-- 1. Resumen: este mes
-- ════════════════════════════════════════════════════════════════════════════
select pg_temp.login_as(:'member_a');
select results_eq(
  format($$select period_start, period_end from public.dashboard_summary(%L, 'this_month', %L)$$, :'org_a', :'now'),
  $$values ('2026-11-01 06:00:00+00'::timestamptz, '2026-12-01 06:00:00+00'::timestamptz)$$,
  '1.1 este mes: del 1 de noviembre 00:00 al 1 de diciembre 00:00, hora de CDMX');
select is((select total_contacts from public.dashboard_summary(:'org_a', 'this_month', :'now')), 3,
  '1.2 total de clientes: 3 (el de la papelera no cuenta)');
select is((select active_leads from public.dashboard_summary(:'org_a', 'this_month', :'now')), 3,
  '1.3 activas: 3 (ni ganadas, ni perdidas, ni en la papelera)');
select is((select pending_leads from public.dashboard_summary(:'org_a', 'this_month', :'now')), 2,
  '1.4 pendientes: 2 (sin fecha o con el seguimiento vencido)');
select is((select overdue_tasks from public.dashboard_summary(:'org_a', 'this_month', :'now')), 1,
  '1.5 tareas vencidas: 1 (pendiente y con fecha anterior a ahora; no completadas, canceladas ni sin fecha)');
select is((select sales_amount from public.dashboard_summary(:'org_a', 'this_month', :'now')), 12500.00::numeric,
  '1.6 ventas registradas este mes: $12,500 (la cotización y la ganada en la papelera no cuentan)');
select is((select sales_count from public.dashboard_summary(:'org_a', 'this_month', :'now')), 1,
  '1.7 una venta este mes (1-nov 00:00 CDMX entra)');
select is((select lost_count from public.dashboard_summary(:'org_a', 'this_month', :'now')), 1,
  '1.8 una perdida este mes');
select is((select close_rate from public.dashboard_summary(:'org_a', 'this_month', :'now')), 0.5::numeric,
  '1.9 tasa de cierre: ganadas / (ganadas + perdidas) = 0.5');
select is((select total_leads from public.dashboard_summary(:'org_a', 'this_month', :'now')), 9,
  '1.10 oportunidades registradas (sin papelera): 9');
select ok((select has_won from public.dashboard_summary(:'org_a', 'this_month', :'now')),
  '1.11 ya tiene alguna venta registrada');

-- ════════════════════════════════════════════════════════════════════════════
-- 2. Mes pasado y últimos 90 días (bordes de fecha)
-- ════════════════════════════════════════════════════════════════════════════
select results_eq(
  format($$select period_start, period_end, sales_amount, sales_count, lost_count, close_rate
           from public.dashboard_summary(%L, 'last_month', %L)$$, :'org_a', :'now'),
  $$values ('2026-10-01 06:00:00+00'::timestamptz, '2026-11-01 06:00:00+00'::timestamptz, 7000.00::numeric, 1, 1, 0.5::numeric)$$,
  '2.1 mes pasado: octubre en CDMX; 31-oct 23:59:59 entra y 1-nov 00:00 no');
select results_eq(
  format($$select period_start, period_end from public.dashboard_summary(%L, 'last_90_days', %L)$$, :'org_a', :'now'),
  $$values ('2026-08-20 06:00:00+00'::timestamptz, '2026-11-18 06:00:00+00'::timestamptz)$$,
  '2.2 últimos 90 días: hoy y los 89 días anteriores, completos, en hora de CDMX');
select results_eq(
  format($$select sales_amount, sales_count, lost_count, close_rate from public.dashboard_summary(%L, 'last_90_days', %L)$$,
         :'org_a', :'now'),
  $$values (19700.00::numeric, 3, 2, 0.6::numeric)$$,
  '2.3 90 días: W1 + W2 + W4 (20-ago 00:00 entra; 19-ago no) y 2 perdidas');
select is((select active_leads from public.dashboard_summary(:'org_a', 'last_month', :'now')), 3,
  '2.4 las activas no dependen del periodo');
-- El mismo instante visto desde otra zona no cambia el corte (siempre CDMX).
select is((select period_start from public.dashboard_summary(:'org_a', 'this_month', '2026-12-01 05:59:59+00')),
  '2026-11-01 06:00:00+00'::timestamptz, '2.5 30-nov 23:59:59 en CDMX (1-dic en UTC) todavía es noviembre');
select is((select period_start from public.dashboard_summary(:'org_a', 'this_month', '2026-12-01 06:00:00+00')),
  '2026-12-01 06:00:00+00'::timestamptz, '2.6 1-dic 00:00 en CDMX ya es diciembre');
select throws_ok(format($$select * from public.dashboard_summary(%L, 'forever', %L)$$, :'org_a', :'now'),
  '22023', 'El periodo no es válido.', '2.7 un periodo desconocido se rechaza');

-- Sin ganadas ni perdidas en el periodo, la tasa de cierre es null (no 0 %).
select is((select close_rate from public.dashboard_summary(:'org_a', 'this_month', '2027-03-15 18:00:00+00')), null,
  '2.8 sin cierres en el periodo: tasa de cierre vacía');
select is((select sales_amount from public.dashboard_summary(:'org_a', 'this_month', '2027-03-15 18:00:00+00')),
  0::numeric, '2.9 sin ventas: $0 (no null)');

-- ════════════════════════════════════════════════════════════════════════════
-- 3. Valor del embudo activo por etapa
-- ════════════════════════════════════════════════════════════════════════════
select results_eq(
  format($$select stage_name, lead_count, total_value from public.dashboard_pipeline_value(%L)$$, :'org_a'),
  $$values ('Nuevo'::text, 1, 1000.00::numeric), ('Contactado', 0, 0.00), ('Cotización enviada', 1, 2500.00),
           ('Negociación', 1, 4000.00)$$,
  '3.1 solo etapas abiertas, en su orden, con las activas (sin papelera) y su valor');

-- ════════════════════════════════════════════════════════════════════════════
-- 4. Actividad reciente
-- ════════════════════════════════════════════════════════════════════════════
select results_eq(
  format($$select type, body, contact_name, lead_title from public.dashboard_recent_activity(%L, 8)$$, :'org_a'),
  $$values ('note'::text, 'Nota más reciente de A'::text, 'Cliente Uno'::text, null::text),
           ('call', 'Llamada sobre L1', null, 'L1 sin seguimiento')$$,
  '4.1 lo más reciente primero, con el contacto o la oportunidad');
select is((select author_name from public.dashboard_recent_activity(:'org_a', 8) where type = 'note'),
  'Admin A', '4.2 con el nombre de quien la registró');
select is((select count(*)::int from public.dashboard_recent_activity(:'org_a', 1)), 1, '4.3 respeta el límite');
select throws_ok(format($$select * from public.dashboard_recent_activity(%L, 500)$$, :'org_a'),
  '22023', 'El límite debe estar entre 1 y 50.', '4.4 el límite tiene tope');

-- ════════════════════════════════════════════════════════════════════════════
-- 5. Aislamiento: B no ve nada de A (y A nada de B)
-- ════════════════════════════════════════════════════════════════════════════
select pg_temp.login_as(:'owner_b');
select throws_ok(format($$select * from public.dashboard_summary(%L, 'this_month', %L)$$, :'org_a', :'now'),
  '42501', 'No tienes acceso a este negocio.', '5.1 owner_b no obtiene el resumen de la Org A');
select throws_ok(format($$select * from public.dashboard_pipeline_value(%L)$$, :'org_a'),
  '42501', 'No tienes acceso a este negocio.', '5.2 ni el valor de su embudo');
select throws_ok(format($$select * from public.dashboard_recent_activity(%L, 8)$$, :'org_a'),
  '42501', 'No tienes acceso a este negocio.', '5.3 ni su actividad');
select throws_ok(format($$select * from public.dashboard_summary(%L, 'this_month', %L)$$, gen_random_uuid(), :'now'),
  '42501', 'No tienes acceso a este negocio.', '5.4 un negocio inventado responde lo mismo');
select results_eq(
  format($$select total_contacts, active_leads, pending_leads, overdue_tasks, sales_count, total_leads
           from public.dashboard_summary(%L, 'last_90_days', %L)$$, :'org_b', :'now'),
  $$values (1, 1, 1, 1, 0, 1)$$,
  '5.5 en su propio negocio, owner_b solo cuenta lo de B');
select results_eq(
  format($$select body from public.dashboard_recent_activity(%L, 8)$$, :'org_b'),
  $$values ('Nota privada de B'::text)$$, '5.6 su actividad es solo la de B');
select is((select sum(total_value) from public.dashboard_pipeline_value(:'org_b')), 777.00::numeric,
  '5.7 el valor de su embudo es solo el de B');

select pg_temp.login_as(:'outsider');
select throws_ok(format($$select * from public.dashboard_summary(%L, 'this_month', %L)$$, :'org_a', :'now'),
  '42501', 'No tienes acceso a este negocio.', '5.8 outsider: sin acceso');
select pg_temp.login_anon();
select throws_ok(format($$select * from public.dashboard_summary(%L, 'this_month', %L)$$, :'org_a', :'now'),
  '42501', null, '5.9 anon no puede ejecutar el resumen');

-- ════════════════════════════════════════════════════════════════════════════
-- 6. Respetan la RLS (security invoker) y el rol
-- ════════════════════════════════════════════════════════════════════════════
select pg_temp.logout();
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'dashboard\_%' and p.prosecdef), 0,
  '6.1 las funciones del panel son security invoker');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'dashboard\_%'), 3, '6.2 son tres');

-- Owner y member ven los mismos números (las definiciones no dependen del rol).
select pg_temp.login_as(:'owner_a');
select results_eq(
  format($$select total_contacts, active_leads, pending_leads, overdue_tasks, sales_amount, sales_count, lost_count
           from public.dashboard_summary(%L, 'last_90_days', %L)$$, :'org_a', :'now'),
  $$values (3, 3, 2, 1, 19700.00::numeric, 3, 2)$$,
  '6.3 owner_a ve los mismos números (lo de la papelera no cuenta para nadie)');

-- Una tarea ligada a un contacto en la papelera: el member no la ve (RLS), así que tampoco la cuenta.
select pg_temp.logout();
insert into public.tasks (organization_id, title, due_at, status, created_by, contact_id)
select :'org_a', 'T6 de un contacto borrado', :'now'::timestamptz - interval '1 day', 'pending', :'owner_a', id
from public.contacts where first_name = 'Cliente Borrado';
select pg_temp.login_as(:'member_a');
select is((select overdue_tasks from public.dashboard_summary(:'org_a', 'this_month', :'now')), 1,
  '6.4 member: la tarea de algo en la papelera no se cuenta (no la ve)');
select pg_temp.login_as(:'owner_a');
select is((select overdue_tasks from public.dashboard_summary(:'org_a', 'this_month', :'now')), 2,
  '6.5 owner: sí la ve y la cuenta (misma RLS que la pantalla de tareas)');

-- ════════════════════════════════════════════════════════════════════════════
-- 7. Datos del negocio: RFC y dirección (checks de public.organizations)
-- ════════════════════════════════════════════════════════════════════════════
select pg_temp.login_as(:'admin_a');
select lives_ok(format($$update public.organizations set tax_id = 'ABC010203XY9', address_line = 'Av. Reforma 100, Col. Centro',
                         postal_code = '06000' where id = %L$$, :'org_a'),
  '7.1 admin_a guarda RFC de persona moral, dirección y código postal');
select lives_ok(format($$update public.organizations set tax_id = 'ÑABC010203XY9' where id = %L$$, :'org_a'),
  '7.2 RFC de persona física (4 letras, con Ñ)');
select throws_ok(format($$update public.organizations set tax_id = 'abc010203xy9' where id = %L$$, :'org_a'),
  '23514', null, '7.3 RFC en minúsculas: rechazado');
select throws_ok(format($$update public.organizations set tax_id = 'ABC0102' where id = %L$$, :'org_a'),
  '23514', null, '7.4 RFC incompleto: rechazado');
select throws_ok(format($$update public.organizations set postal_code = '0600' where id = %L$$, :'org_a'),
  '23514', null, '7.5 código postal de 4 dígitos: rechazado');
select throws_ok(format($$update public.organizations set address_line = repeat('x', 301) where id = %L$$, :'org_a'),
  '23514', null, '7.6 dirección de más de 300 caracteres: rechazada');
select lives_ok(format($$update public.organizations set tax_id = null, address_line = null, postal_code = null where id = %L$$, :'org_a'),
  '7.7 son opcionales: se pueden borrar');
select pg_temp.login_as(:'member_a');
with u as (update public.organizations set tax_id = 'XYZ010203AB1' where id = :'org_a' returning 1)
select is(count(*)::int, 0, '7.8 un member no cambia el RFC') from u;

select * from finish();
rollback;
