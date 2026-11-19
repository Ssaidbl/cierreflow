-- Exportar los datos del negocio (2026-11-19).
-- Owner y Admin exportan contactos, oportunidades, tareas y actividades a Excel o CSV. Los datos se piden por lotes
-- (export_* con p_after/p_limit, security invoker: la RLS de quien llama sigue aplicando) y la exportación deja UNA
-- entrada en la bitácora con solo conteos (start_data_export). Un Member no puede exportar, y nadie exporta un negocio
-- ajeno. No se exporta lo que está en la papelera.
begin;
\ir _fixtures.psql

select plan(41);

-- ── Datos de prueba ─────────────────────────────────────────────────────────
select pg_temp.login_as(:'owner_a');
insert into public.contacts (organization_id, first_name, last_name, email, phone, source, notes, owner_id)
values (:'org_a', 'Ana', 'Exporta', 'ana.export@example.com', '+525511112222', 'referral', 'Nota de Ana', :'admin_a')
returning id as c1 \gset
insert into public.contacts (organization_id, first_name, email)
values (:'org_a', 'Beto', 'beto.export@example.com') returning id as c2 \gset
insert into public.contacts (organization_id, first_name, email)
values (:'org_a', 'Papelera', 'papelera.export@example.com') returning id as c_trash \gset
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, owner_id)
values (:'org_a', :'c1', :'pipeline_a', :'stage_a_new', 'Afinación (export)', 3500.50, :'owner_a') returning id as l1 \gset
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value)
values (:'org_a', :'c2', :'pipeline_a', :'stage_a_won', 'Frenos (export)', 1200) returning id as l_won \gset
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value)
values (:'org_a', :'c2', :'pipeline_a', :'stage_a_new', 'En la papelera (export)', 10) returning id as l_trash \gset
-- Una tarea y una nota de la oportunidad que se va a la papelera: tampoco se exportan.
insert into public.tasks (organization_id, title, lead_id) values (:'org_a', 'Tarea de la oportunidad borrada', :'l_trash')
returning id as t_lead_trash \gset
insert into public.activities (organization_id, lead_id, type, body) values (:'org_a', :'l_trash', 'note', 'Oculta también')
returning id as a_lead_trash \gset
update public.leads set deleted_at = now() where id = :'l_trash';
-- Un cambio de etapa (lo registra el trigger, con las etapas en metadata y el motivo de pérdida en body).
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value)
values (:'org_a', :'c2', :'pipeline_a', :'stage_a_new', 'Pintura (export)', 900) returning id as l_lost \gset
update public.leads set stage_id = :'stage_a_lost', lost_reason = 'Le pareció caro' where id = :'l_lost';
insert into public.tasks (organization_id, title, priority, contact_id) values (:'org_a', 'Llamar a Ana', 'high', :'c1')
returning id as t1 \gset
insert into public.tasks (organization_id, title) values (:'org_a', 'Tarea suelta') returning id as t2 \gset
insert into public.tasks (organization_id, title, contact_id) values (:'org_a', 'Tarea de la papelera', :'c_trash')
returning id as t_trash \gset
insert into public.task_assignments (organization_id, task_id, user_id) values
  (:'org_a', :'t1', :'member_a'), (:'org_a', :'t1', :'admin_a');
insert into public.activities (organization_id, contact_id, type, body) values (:'org_a', :'c1', 'note', 'Pidió cotización')
returning id as a1 \gset
insert into public.activities (organization_id, lead_id, type, body) values (:'org_a', :'l1', 'call', 'Llamada')
returning id as a2 \gset
insert into public.activities (organization_id, contact_id, type, body) values (:'org_a', :'c_trash', 'note', 'Oculta')
returning id as a_trash \gset
update public.contacts set deleted_at = now() where id = :'c_trash';

select pg_temp.login_as(:'owner_b');
insert into public.contacts (organization_id, first_name, email) values (:'org_b', 'Cliente B', 'cliente.b@example.com')
returning id as cb \gset
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
values (:'org_b', :'cb', :'pipeline_b', :'stage_b_new', 'Oportunidad B');
insert into public.tasks (organization_id, title) values (:'org_b', 'Tarea B');
insert into public.activities (organization_id, contact_id, type, body) values (:'org_b', :'cb', 'note', 'Nota B');
select pg_temp.logout();

-- ── 1. Privilegios ──────────────────────────────────────────────────────────
select ok(not has_function_privilege('anon', 'public.export_contacts(uuid, uuid, integer)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.export_leads(uuid, uuid, integer)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.export_tasks(uuid, uuid, integer)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.export_activities(uuid, uuid, integer)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.start_data_export(uuid, text, text[])', 'EXECUTE'),
  '1.1 anon no exporta');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'public' and p.proname like 'export\_%' and p.prosecdef),
  '1.2 las funciones de exportación son security invoker (la RLS de quien llama aplica)');

-- ── 2. Un Member no exporta ─────────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select throws_ok(format('select * from public.export_contacts(%L)', :'org_a'), '42501',
  'Solo el propietario o un administrador del negocio pueden exportar los datos.', '2.1 contactos');
select throws_ok(format('select * from public.export_leads(%L)', :'org_a'), '42501', null, '2.2 oportunidades');
select throws_ok(format('select * from public.export_tasks(%L)', :'org_a'), '42501', null, '2.3 tareas');
select throws_ok(format('select * from public.export_activities(%L)', :'org_a'), '42501', null, '2.4 actividades');
select throws_ok(format('select public.start_data_export(%L, %L, %L)', :'org_a', 'xlsx', '{contacts}'), '42501', null,
  '2.5 ni deja registro de exportación');

-- ── 3. Aislamiento A/B ──────────────────────────────────────────────────────
select pg_temp.login_as(:'owner_b');
select throws_ok(format('select * from public.export_contacts(%L)', :'org_a'), '42501', null,
  '3.1 el owner de B no exporta los contactos de A');
select throws_ok(format('select * from public.export_activities(%L)', :'org_a'), '42501', null,
  '3.2 ni sus actividades');
select throws_ok(format('select public.start_data_export(%L, %L, %L)', :'org_a', 'csv', '{leads}'), '42501', null,
  '3.3 ni registra una exportación en A');
select results_eq(format('select first_name from public.export_contacts(%L)', :'org_b'), $$values ('Cliente B'::text)$$,
  '3.4 de su negocio exporta solo lo suyo');
select pg_temp.login_as(:'outsider');
select throws_ok(format('select * from public.export_leads(%L)', :'org_a'), '42501', null,
  '3.5 una cuenta sin negocio no exporta');
select throws_ok(format('select * from public.export_tasks(%L)', 'f0000000-0000-4000-8000-000000000000'), '42501', null,
  '3.6 el mismo error con un negocio inexistente');

-- ── 4. Contactos ────────────────────────────────────────────────────────────
select pg_temp.login_as(:'owner_a');
select set_eq(format('select id from public.export_contacts(%L)', :'org_a'),
  format('values (%L::uuid), (%L::uuid)', :'c1', :'c2'),
  '4.1 los contactos de A, sin los de B ni los de la papelera');
select results_eq(
  format($$select first_name, last_name, email, phone, source, notes, owner_name
           from public.export_contacts(%L) where id = %L$$, :'org_a', :'c1'),
  $$values ('Ana'::text, 'Exporta'::text, 'ana.export@example.com'::text, '+525511112222'::text, 'referral'::text,
            'Nota de Ana'::text, 'Admin A'::text)$$,
  '4.2 con sus datos y el nombre de su responsable');
-- Por lotes: de uno en uno, en orden de id, sin repetir ni saltar.
select (select id from public.export_contacts(:'org_a', null, 1)) as first_id \gset
select (select id from public.export_contacts(:'org_a', :'first_id', 1)) as second_id \gset
select is(array[:'first_id', :'second_id']::uuid[],
  (select array_agg(x order by x) from unnest(array[:'c1', :'c2']::uuid[]) as x),
  '4.3 por lotes de 1: primero el id menor, luego el siguiente');
select is((select count(*)::int from public.export_contacts(:'org_a', :'second_id', 1)), 0, '4.4 y después ya no hay más');
select throws_ok(format('select * from public.export_contacts(%L, null, 0)', :'org_a'), '22023', null,
  '4.5 el lote es de al menos 1 fila');
select throws_ok(format('select * from public.export_contacts(%L, null, 1001)', :'org_a'), '22023', null,
  '4.6 y de máximo 1,000');

-- ── 5. Oportunidades ────────────────────────────────────────────────────────
select set_eq(format('select id from public.export_leads(%L)', :'org_a'),
  format('values (%L::uuid), (%L::uuid), (%L::uuid)', :'l1', :'l_won', :'l_lost'),
  '5.1 abiertas, ganadas y perdidas, sin la de la papelera');
select results_eq(
  format($$select title, contact_name, contact_phone, stage_name, status, value, owner_name, closed_at is null
           from public.export_leads(%L) where id = %L$$, :'org_a', :'l1'),
  $$values ('Afinación (export)'::text, 'Ana Exporta'::text, '+525511112222'::text, 'Nuevo'::text, 'open'::text,
            3500.50::numeric, 'Owner A'::text, true)$$,
  '5.2 con contacto, etapa, estado, valor y responsable');
select results_eq(
  format($$select stage_name, status, closed_at is not null from public.export_leads(%L) where id = %L$$, :'org_a', :'l_won'),
  $$values ('Ganado'::text, 'won'::text, true)$$,
  '5.3 la ganada lleva su fecha de cierre');

-- ── 6. Tareas ───────────────────────────────────────────────────────────────
select set_eq(format('select id from public.export_tasks(%L)', :'org_a'),
  format('select id from public.tasks where organization_id = %L and id not in (%L, %L)', :'org_a', :'t_trash', :'t_lead_trash'),
  '6.1 todas las de A menos las ligadas a un contacto o a una oportunidad en la papelera');
select results_eq(
  format($$select title, status, priority, contact_name, assignees from public.export_tasks(%L) where id = %L$$, :'org_a', :'t1'),
  $$values ('Llamar a Ana'::text, 'pending'::text, 'high'::text, 'Ana Exporta'::text, 'Admin A, Member A'::text)$$,
  '6.2 con su contacto y sus responsables');
select is((select assignees from public.export_tasks(:'org_a') where id = :'t2'), null, '6.3 sin responsables: vacío');

-- ── 7. Actividades ──────────────────────────────────────────────────────────
select set_eq(format('select id from public.export_activities(%L)', :'org_a'),
  format($$select id from public.activities where organization_id = %L and id not in (%L, %L)$$, :'org_a', :'a_trash', :'a_lead_trash'),
  '7.1 todo el historial de A menos lo ligado a un contacto o a una oportunidad en la papelera (incluye el cambio de etapa)');
select results_eq(
  format($$select type, body, contact_name, lead_title, author_name from public.export_activities(%L) where id = %L$$, :'org_a', :'a2'),
  $$values ('call'::text, 'Llamada'::text, 'Ana Exporta'::text, 'Afinación (export)'::text, 'Owner A'::text)$$,
  '7.2 con contacto (de la oportunidad), oportunidad y autor');
select results_eq(
  format($$select type, body, contact_name, lead_title from public.export_activities(%L) where lead_title = 'Pintura (export)'$$, :'org_a'),
  $$values ('stage_change'::text, 'De Nuevo a Perdido. Motivo: Le pareció caro'::text, 'Beto'::text, 'Pintura (export)'::text)$$,
  '7.3 un cambio de etapa se exporta con las etapas (como en el historial) y el motivo de pérdida');

-- ── 8. El Admin también exporta ─────────────────────────────────────────────
select pg_temp.login_as(:'admin_a');
select is((select count(*)::int from public.export_contacts(:'org_a')), 2, '8.1 el admin exporta los contactos');
select is((select count(*)::int from public.export_leads(:'org_a')), 3, '8.2 y las oportunidades');

-- ── 9. Registro en la bitácora: solo conteos ────────────────────────────────
select throws_ok(format('select public.start_data_export(%L, %L, %L)', :'org_a', 'pdf', '{contacts}'), '22023', null,
  '9.1 formato inválido');
select throws_ok(format('select public.start_data_export(%L, %L, %L)', :'org_a', 'csv', '{}'), '22023', null,
  '9.2 sin nada que exportar');
select throws_ok(format('select public.start_data_export(%L, %L, %L)', :'org_a', 'csv', '{contacts,passwords}'), '22023', null,
  '9.3 algo que no se exporta');
select is(public.start_data_export(:'org_a', 'xlsx', '{contacts,leads,tasks,activities}'),
  jsonb_build_object('contacts', 2, 'leads', 3, 'tasks', 2,
                     'activities', (select count(*)::int from public.export_activities(:'org_a'))),
  '9.4 devuelve cuántas filas tiene cada parte, igual que las funciones de exportación');
select pg_temp.logout();

select results_eq(
  format($$select action, actor_id, actor_label, table_name, record_id, changes - 'activities'
           from public.audit_logs where organization_id = %L and action = 'data_export'$$, :'org_a'),
  format($$values ('data_export'::text, %L::uuid, 'Admin A (test.admin.a@example.com)'::text, 'organizations'::text, %L::text,
                   '{"leads": 3, "tasks": 2, "format": "xlsx", "contacts": 2}'::jsonb)$$, :'admin_a', :'org_a'),
  '9.5 la bitácora tiene una entrada con quién exportó, el formato y los conteos');
select is(
  (select count(*)::int from public.audit_logs
   where organization_id = :'org_a' and action = 'data_export'
     and (changes::text ~* 'ana|beto|example\.com|5511112222|cotiz' or subject_label is not null)),
  0, '9.6 sin nombres, correos, teléfonos ni textos de los clientes');

select pg_temp.login_as(:'owner_b');
select is(public.start_data_export(:'org_b', 'csv', '{leads}'), '{"leads": 1}'::jsonb,
  '9.7 una exportación CSV de una sola parte registra solo esa parte');
select pg_temp.logout();
select is((select count(*)::int from public.audit_logs where action = 'data_export'), 2,
  '9.8 cada negocio tiene solo su registro');
select is((select count(*)::int from public.audit_logs where action = 'data_export' and organization_id = :'org_b'), 1,
  '9.9 el de B en B');

-- ── 10. La exportación no cambia datos ──────────────────────────────────────
select is((select count(*)::int from public.contacts where organization_id = :'org_a'), 3,
  '10.1 los contactos de A siguen ahí (2 activos y 1 en la papelera)');
select is((select count(*)::int from public.audit_logs where action = 'data_export' and organization_id = :'org_a'), 1,
  '10.2 pedir los lotes no escribe en la bitácora; solo start_data_export');

select * from finish();
rollback;
