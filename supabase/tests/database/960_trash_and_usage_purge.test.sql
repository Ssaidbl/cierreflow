-- Papelera a 30 días y usage_events a 12 meses (auditoría de cumplimiento, 2026-11-18).
-- private.purge_trash() borra definitivamente los contactos y oportunidades que llevan MÁS de 30 días en la
-- papelera (con sus notas, tareas y, en un contacto, sus oportunidades). private.purge_usage_events() borra los
-- eventos de uso con más de 12 meses. pg_cron las ejecuta a diario; nadie las puede llamar por la API.
begin;
\ir _fixtures.psql

select plan(34);

-- ── 1. Estructura ───────────────────────────────────────────────────────────
select has_function('private', 'purge_trash', array['timestamp with time zone'], '1.1 existe private.purge_trash(timestamptz)');
select has_function('private', 'purge_usage_events', array['timestamp with time zone'],
  '1.2 existe private.purge_usage_events(timestamptz)');
select ok(not (select prosecdef from pg_proc where oid = 'private.purge_trash(timestamptz)'::regprocedure)
          and not (select prosecdef from pg_proc where oid = 'private.purge_usage_events(timestamptz)'::regprocedure),
  '1.3 las dos son security invoker (las ejecuta el dueño de las tablas desde pg_cron)');
select ok(not has_function_privilege('authenticated', 'private.purge_trash(timestamptz)', 'execute')
          and not has_function_privilege('anon', 'private.purge_trash(timestamptz)', 'execute')
          and not has_function_privilege('authenticated', 'private.purge_usage_events(timestamptz)', 'execute')
          and not has_function_privilege('anon', 'private.purge_usage_events(timestamptz)', 'execute'),
  '1.4 ni anon ni authenticated las pueden ejecutar');
select is((select count(*)::int from cron.job
           where jobname = 'cierreflow-purge-trash' and command = 'select private.purge_trash()'
             and schedule = '27 9 * * *' and active),
  1, '1.5 pg_cron vacía la papelera todos los días a las 09:27 UTC');
select is((select count(*)::int from cron.job
           where jobname = 'cierreflow-purge-usage-events' and command = 'select private.purge_usage_events()'
             and schedule = '37 9 * * *' and active),
  1, '1.6 pg_cron purga usage_events todos los días a las 09:37 UTC');

-- ── 2. Escenario, con una fecha fija: "ahora" = 2026-11-18 00:00 UTC ────────
-- Org A:
--   c_old   en la papelera desde hace 31 días, con una oportunidad cerrada (fuera de la papelera), una nota y una tarea
--   c_edge  en la papelera desde hace exactamente 30 días
--   c_new   en la papelera desde hace 29 días
--   c_live  activo, con:
--     l_old   oportunidad en la papelera desde hace 40 días, con nota, tarea y responsable
--     l_new   oportunidad en la papelera desde hace 5 días
--     l_live  oportunidad activa
-- Org B:
--   cb_old  en la papelera desde hace 60 días (la purga es de todos los negocios)
\set now '2026-11-18 00:00:00+00'

insert into public.contacts (organization_id, first_name, deleted_at) values
  (:'org_a', 'Viejo', timestamptz :'now' - interval '31 days'),
  (:'org_a', 'Limite', timestamptz :'now' - interval '30 days'),
  (:'org_a', 'Reciente', timestamptz :'now' - interval '29 days'),
  (:'org_a', 'Activo', null),
  (:'org_b', 'Viejo B', timestamptz :'now' - interval '60 days');
select id as c_old from public.contacts where first_name = 'Viejo' \gset
select id as c_edge from public.contacts where first_name = 'Limite' \gset
select id as c_new from public.contacts where first_name = 'Reciente' \gset
select id as c_live from public.contacts where first_name = 'Activo' \gset
select id as cb_old from public.contacts where first_name = 'Viejo B' \gset

insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, deleted_at) values
  (:'org_a', :'c_old', :'pipeline_a', :'stage_a_won', 'Venta del contacto viejo', null),
  (:'org_a', :'c_live', :'pipeline_a', :'stage_a_new', 'Oportunidad vieja', timestamptz :'now' - interval '40 days'),
  (:'org_a', :'c_live', :'pipeline_a', :'stage_a_new', 'Oportunidad reciente', timestamptz :'now' - interval '5 days'),
  (:'org_a', :'c_live', :'pipeline_a', :'stage_a_new', 'Oportunidad activa', null);
select id as l_of_old from public.leads where title = 'Venta del contacto viejo' \gset
select id as l_old from public.leads where title = 'Oportunidad vieja' \gset
select id as l_new from public.leads where title = 'Oportunidad reciente' \gset
select id as l_live from public.leads where title = 'Oportunidad activa' \gset

insert into public.activities (organization_id, contact_id, lead_id, type, body) values
  (:'org_a', :'c_old', null, 'note', 'Nota del contacto viejo'),
  (:'org_a', null, :'l_old', 'note', 'Nota de la oportunidad vieja'),
  (:'org_a', :'c_live', null, 'note', 'Nota del contacto activo');
insert into public.tasks (organization_id, title, contact_id, lead_id) values
  (:'org_a', 'Tarea del contacto viejo', :'c_old', null),
  (:'org_a', 'Tarea de la oportunidad vieja', null, :'l_old'),
  (:'org_a', 'Tarea de la oportunidad activa', null, :'l_live');
select id as t_old from public.tasks where title = 'Tarea de la oportunidad vieja' \gset
insert into public.task_assignments (organization_id, task_id, user_id) values (:'org_a', :'t_old', :'member_a');

select count(*)::int as contacts_before from public.contacts \gset
select count(*)::int as leads_before from public.leads \gset

select is(private.purge_trash(:'now'),
  jsonb_build_object('contacts', 2, 'leads', 2),
  '2.1 devuelve cuántos borró: 2 contactos (A y B) y 2 oportunidades (la vieja y la del contacto viejo)');

select is((select count(*)::int from public.contacts where id in (:'c_old', :'cb_old')), 0,
  '2.2 los contactos con más de 30 días en la papelera ya no existen (de cualquier negocio)');
select is((select count(*)::int from public.contacts where id = :'c_edge'), 1,
  '2.3 el que cumple exactamente 30 días se conserva (se borra al día siguiente)');
select is((select count(*)::int from public.contacts where id in (:'c_new', :'c_live')), 2,
  '2.4 el reciente y el activo se conservan');
select is((select count(*)::int from public.leads where id = :'l_of_old'), 0,
  '2.5 las oportunidades de un contacto borrado se borran con él');
select is((select count(*)::int from public.leads where id = :'l_old'), 0,
  '2.6 la oportunidad con más de 30 días en la papelera ya no existe');
select is((select count(*)::int from public.leads where id in (:'l_new', :'l_live')), 2,
  '2.7 la reciente y la activa se conservan');
select is((select count(*)::int from public.activities
           where body in ('Nota del contacto viejo', 'Nota de la oportunidad vieja')), 0,
  '2.8 las notas de lo borrado se borran');
select is((select count(*)::int from public.activities where body = 'Nota del contacto activo'), 1,
  '2.9 las demás notas se conservan');
select is((select count(*)::int from public.tasks
           where title in ('Tarea del contacto viejo', 'Tarea de la oportunidad vieja')), 0,
  '2.10 las tareas de lo borrado se borran');
select is((select count(*)::int from public.task_assignments where task_id = :'t_old'), 0,
  '2.11 y sus responsables');
select is((select count(*)::int from public.tasks where title = 'Tarea de la oportunidad activa'), 1,
  '2.12 las demás tareas se conservan');
select is((select count(*)::int from public.contacts), :contacts_before - 2, '2.13 ningún otro contacto se tocó');
select is((select count(*)::int from public.leads), :leads_before - 2, '2.14 ninguna otra oportunidad se tocó');
select is(private.purge_trash(:'now'), jsonb_build_object('contacts', 0, 'leads', 0),
  '2.15 repetirla no borra nada más');
select is(private.purge_trash(timestamptz :'now' + interval '1 day'), jsonb_build_object('contacts', 1, 'leads', 0),
  '2.16 al día siguiente se borra el que cumplía 30 días');

-- La bitácora registra el borrado definitivo, sin quién (lo hizo el sistema) ni datos personales.
select ok(exists (select 1 from public.audit_logs where table_name = 'contacts' and action = 'delete'
                  and record_id = :'c_old' and actor_id is null),
  '2.17 el borrado definitivo queda en la bitácora, hecho por el sistema');
select ok(not exists (select 1 from public.audit_logs where table_name = 'contacts' and action = 'delete'
                      and record_id = :'c_old' and changes::text ~ 'Viejo'),
  '2.18 sin el nombre del contacto');

-- ── 3. usage_events a 12 meses ──────────────────────────────────────────────
delete from public.usage_events;
insert into public.usage_events (organization_id, event_type, occurred_at) values
  (:'org_a', 'contact.created', timestamptz :'now' - interval '13 months'),
  (:'org_b', 'lead.created', timestamptz :'now' - interval '12 months' - interval '1 second'),
  (:'org_a', 'task.created', timestamptz :'now' - interval '12 months'),
  (:'org_a', 'lead.won', timestamptz :'now' - interval '11 months'),
  (:'org_b', 'member.added', timestamptz :'now' - interval '1 day');
select count(*)::int as audit_before from public.audit_logs \gset
select is(private.purge_usage_events(:'now'), 2, '3.1 borra los 2 eventos con más de 12 meses');
select is((select count(*)::int from public.usage_events where occurred_at < timestamptz :'now' - interval '12 months'),
  0, '3.2 ya no queda ninguno con más de 12 meses (de cualquier negocio)');
select is((select count(*)::int from public.usage_events), 3,
  '3.3 el que cumple exactamente 12 meses y los recientes se conservan');
select is((select count(*)::int from public.audit_logs), :audit_before, '3.4 no toca la bitácora');
select is(private.purge_usage_events(:'now'), 0, '3.5 repetirla no borra nada más');

-- ── 4. Por la API no se puede llamar ────────────────────────────────────────
select pg_temp.login_as(:'owner_a');
select throws_ok('select private.purge_trash()', '42501', null, '4.1 ni el owner puede vaciar la papelera así');
select throws_ok('select private.purge_usage_events()', '42501', null, '4.2 ni purgar usage_events');
-- Y nadie borra físicamente por la API (el borrado definitivo solo lo hace pg_cron).
select throws_ok(format('delete from public.contacts where id = %L', :'c_new'), '42501', null,
  '4.3 el owner no borra físicamente un contacto de la papelera');
select throws_ok(format('delete from public.leads where id = %L', :'l_new'), '42501', null,
  '4.4 ni una oportunidad');
select pg_temp.logout();
select is((select count(*)::int from public.contacts where id = :'c_new'), 1, '4.5 sigue en la papelera');

select * from finish();
rollback;
