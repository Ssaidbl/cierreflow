-- Tareas ligadas a un contacto o a una oportunidad, y sus responsables (task_assignments). Sesión 6.
-- docs/SECURITY.md §4 "tasks" y "task_assignments", §6 pruebas 9, 12, 13, 15 y 35; docs/DATABASE.md §3.12 y §3.13.
--   1. Vínculos: contacto u oportunidad (no ambos) del MISMO negocio, activos al crear; no se cambian después.
--   2. Visibilidad: una tarea de algo en la papelera no la ve un member; la vista task_list la oculta a todos.
--   3. Aislamiento A/B, outsider y anon en tasks, task_assignments y task_list.
--   4. Responsables: solo miembros del mismo negocio; quien asigna es quien llama; sin UPDATE; cascadas.
--   5. Permisos por rol para borrar: un member solo las que creó; Owner y Admin cualquiera.
--   6. RPC create_task y update_task: la tarea y sus responsables en una sola operación (todo o nada).
begin;
\ir _fixtures.psql

select plan(88);

create function pg_temp.task_id(p_title text) returns uuid language sql as $$
  select id from public.tasks where title = p_title
$$;
grant execute on function pg_temp.task_id(text) to authenticated;

-- ── Preparación ─────────────────────────────────────────────────────────────
insert into public.contacts (organization_id, first_name, created_by) values
  (:'org_a', 'Ana', :'member_a'),
  (:'org_a', 'Beto', :'admin_a'),
  (:'org_b', 'Carla', :'owner_b');
select id as contact_ana from public.contacts where first_name = 'Ana' \gset
select id as contact_beto from public.contacts where first_name = 'Beto' \gset
select id as contact_carla from public.contacts where first_name = 'Carla' \gset

insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, created_by) values
  (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', 'Afinación', :'member_a'),
  (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', 'Frenos', :'member_a'),
  (:'org_b', :'contact_carla', :'pipeline_b', :'stage_b_new', 'Servicio de B', :'owner_b');
select id as lead_afinacion from public.leads where title = 'Afinación' \gset
select id as lead_frenos from public.leads where title = 'Frenos' \gset
select id as lead_b from public.leads where title = 'Servicio de B' \gset

-- ── 1. Columnas y vínculos ──────────────────────────────────────────────────
select has_column('public', 'tasks', 'contact_id', 'tasks.contact_id existe');
select has_column('public', 'tasks', 'lead_id', 'tasks.lead_id existe');
select has_table('public', 'task_assignments', 'task_assignments existe');

select pg_temp.login_as(:'member_a');
select lives_ok(format($$insert into public.tasks (organization_id, title, contact_id) values (%L, 'Llamar a Ana', %L)$$,
                       :'org_a', :'contact_ana'), 'member_a crea una tarea ligada a un contacto de su negocio');
select lives_ok(format($$insert into public.tasks (organization_id, title, lead_id, due_at, priority)
                         values (%L, 'Enviar cotización', %L, now() - interval '1 hour', 'high')$$,
                       :'org_a', :'lead_afinacion'), 'member_a crea una tarea ligada a una oportunidad de su negocio');
select lives_ok(format($$insert into public.tasks (organization_id, title, lead_id) values (%L, 'Revisar frenos', %L)$$,
                       :'org_a', :'lead_frenos'), 'member_a crea otra tarea ligada a una oportunidad');
select lives_ok(format($$insert into public.tasks (organization_id, title) values (%L, 'Tarea general')$$, :'org_a'),
  'una tarea puede no estar ligada a nada');
select throws_ok(format($$insert into public.tasks (organization_id, title, contact_id, lead_id) values (%L, 'x', %L, %L)$$,
                        :'org_a', :'contact_ana', :'lead_afinacion'),
  '23514', null, 'una tarea se liga a un contacto O a una oportunidad, no a ambos');
select throws_ok(format($$insert into public.tasks (organization_id, title, contact_id) values (%L, 'x', %L)$$,
                        :'org_a', :'contact_carla'),
  '42501', null, 'una tarea de A no se liga a un contacto de B (RLS, sin revelar si existe)');
select throws_ok(format($$insert into public.tasks (organization_id, title, lead_id) values (%L, 'x', %L)$$,
                        :'org_a', :'lead_b'),
  '42501', null, 'una tarea de A no se liga a una oportunidad de B (RLS)');
select throws_ok(format($$insert into public.tasks (organization_id, title, contact_id) values (%L, 'x', gen_random_uuid())$$,
                        :'org_a'),
  '42501', null, 'un contacto inventado responde lo mismo que uno de otro negocio');
select pg_temp.login_as(:'owner_b');
select throws_ok(format($$insert into public.tasks (organization_id, title, lead_id) values (%L, 'x', %L)$$,
                        :'org_b', :'lead_afinacion'),
  '42501', null, 'una tarea de B no se liga a una oportunidad de A (RLS)');
-- Sin RLS (llave secreta), la FK compuesta lo impide igual.
select pg_temp.logout();
select throws_ok(format($$insert into public.tasks (organization_id, title, contact_id) values (%L, 'x', %L)$$,
                        :'org_a', :'contact_carla'),
  '23503', null, 'FK: ni sin RLS se liga una tarea de A a un contacto de B');
select throws_ok(format($$insert into public.tasks (organization_id, title, lead_id) values (%L, 'x', %L)$$,
                        :'org_a', :'lead_b'),
  '23503', null, 'FK: ni sin RLS se liga una tarea de A a una oportunidad de B');
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.tasks (organization_id, title, due_at) values (%L, 'x', '1999-12-31')$$, :'org_a'),
  '23514', null, 'fecha de vencimiento absurda rechazada');

-- El vínculo no se cambia después de crearla.
select throws_ok(format($$update public.tasks set contact_id = %L where title = 'Tarea general'$$, :'contact_ana'),
  '42501', null, 'contact_id no se edita (sin privilegio de columna)');
select throws_ok(format($$update public.tasks set lead_id = %L where title = 'Tarea general'$$, :'lead_afinacion'),
  '42501', null, 'lead_id no se edita (sin privilegio de columna)');
select pg_temp.logout();
select throws_ok(format($$update public.tasks set lead_id = %L where title = 'Llamar a Ana'$$, :'lead_frenos'),
  '42501', null, 'ni con la llave secreta se cambia el vínculo (trigger)');

-- Editar, priorizar, completar y reabrir.
select pg_temp.login_as(:'member_a');
select lives_ok($$update public.tasks set title = 'Llamar a Ana (urgente)', priority = 'high', due_at = now() + interval '2 days'
                  where title = 'Llamar a Ana'$$, 'member_a edita, prioriza y reprograma una tarea');
select lives_ok($$update public.tasks set status = 'done' where title = 'Tarea general'$$, 'member_a completa una tarea');
select pg_temp.logout();
select results_eq($$select status, completed_by from public.tasks where title = 'Tarea general'$$,
  format($$values ('done'::text, %L::uuid)$$, :'member_a'), 'al completarla queda quién la completó');
select pg_temp.login_as(:'member_a');
update public.tasks set status = 'pending' where title = 'Tarea general';
select pg_temp.logout();
select results_eq($$select status, completed_at from public.tasks where title = 'Tarea general'$$,
  $$values ('pending'::text, null::timestamptz)$$, 'al reabrirla vuelve a pendiente sin fecha de completada');

-- ── 2. Contacto u oportunidad en la papelera ────────────────────────────────
select pg_temp.login_as(:'admin_a');
update public.leads set deleted_at = now() where id = :'lead_frenos';
update public.contacts set deleted_at = now() where id = :'contact_beto';
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.tasks where lead_id = :'lead_frenos'), 0,
  'member_a no ve las tareas de una oportunidad en la papelera');
update public.tasks set title = 'Cambiada' where title = 'Revisar frenos';
delete from public.tasks where title = 'Revisar frenos';
select throws_ok(format($$insert into public.tasks (organization_id, title, lead_id) values (%L, 'x', %L)$$,
                        :'org_a', :'lead_frenos'),
  '42501', null, 'member_a no crea tareas de una oportunidad en la papelera');
select throws_ok(format($$insert into public.tasks (organization_id, title, contact_id) values (%L, 'x', %L)$$,
                        :'org_a', :'contact_beto'),
  '42501', null, 'member_a no crea tareas de un contacto en la papelera');
select pg_temp.login_as(:'admin_a');
select is((select count(*)::int from public.tasks where lead_id = :'lead_frenos'), 1,
  'admin_a sí ve la tarea de la oportunidad en la papelera');
select is((select title from public.tasks where lead_id = :'lead_frenos'), 'Revisar frenos',
  'member_a no pudo editar ni borrar la tarea de la oportunidad en la papelera');
select throws_ok(format($$insert into public.tasks (organization_id, title, lead_id) values (%L, 'x', %L)$$,
                        :'org_a', :'lead_frenos'),
  '42501', null, 'nadie (ni admin_a) crea tareas de algo en la papelera');
select is((select count(*)::int from public.task_list where lead_id = :'lead_frenos'), 0,
  'task_list oculta a todos las tareas de algo en la papelera');
-- Al restaurarla, sus tareas vuelven.
update public.leads set deleted_at = null where id = :'lead_frenos';
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.task_list where lead_id = :'lead_frenos'), 1,
  'al restaurar la oportunidad, su tarea vuelve a verse');

-- task_list: datos del contacto y la oportunidad.
select results_eq(format($$select related_contact_id, contact_name, lead_title from public.task_list where title = 'Enviar cotización'$$),
  format($$values (%L::uuid, 'Ana'::text, 'Afinación'::text)$$, :'contact_ana'),
  'task_list trae el contacto de la oportunidad ligada');
select results_eq(format($$select related_contact_id, contact_name, lead_title from public.task_list where title = 'Llamar a Ana (urgente)'$$),
  format($$values (%L::uuid, 'Ana'::text, null::text)$$, :'contact_ana'),
  'task_list trae el contacto ligado directamente');
select pg_temp.logout();

-- ── 3. Aislamiento entre negocios ───────────────────────────────────────────
select pg_temp.login_as(:'owner_b');
insert into public.tasks (organization_id, title, lead_id) values (:'org_b', 'Tarea de B', :'lead_b');
select id as task_b from public.tasks where title = 'Tarea de B' \gset
insert into public.task_assignments (organization_id, task_id, user_id) values (:'org_b', :'task_b', :'owner_b');
select pg_temp.logout();
select id as task_cotizacion from public.tasks where title = 'Enviar cotización' \gset
select id as task_ana from public.tasks where title = 'Llamar a Ana (urgente)' \gset

select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.tasks where organization_id = :'org_b'), 0, 'prueba 9: member_a ve 0 tareas de B');
select is((select count(*)::int from public.task_assignments where organization_id = :'org_b'), 0,
  'prueba 9: member_a ve 0 asignaciones de B');
select is((select count(*)::int from public.task_list where organization_id = :'org_b'), 0, 'task_list tampoco muestra las de B');
select throws_ok(format($$insert into public.tasks (organization_id, title) values (%L, 'x')$$, :'org_b'),
  '42501', null, 'prueba 12: member_a no crea tareas en B');
select throws_ok(format($$insert into public.task_assignments (organization_id, task_id, user_id) values (%L, %L, %L)$$,
                        :'org_b', :'task_b', :'member_a'),
  '42501', null, 'prueba 12: member_a no se asigna una tarea de B');
select throws_ok(format($$insert into public.task_assignments (organization_id, task_id, user_id) values (%L, %L, %L)$$,
                        :'org_a', :'task_b', :'member_a'),
  '42501', null, 'member_a no asigna una tarea de B haciéndola pasar por de A');
update public.tasks set title = 'Hackeada', status = 'done' where id = :'task_b';
delete from public.tasks where id = :'task_b';
delete from public.task_assignments where task_id = :'task_b';
select pg_temp.login_as(:'owner_b');
select results_eq(format($$select title, status from public.tasks where id = %L$$, :'task_b'),
  $$values ('Tarea de B'::text, 'pending'::text)$$, 'prueba 13: la tarea de B no cambió ni se borró');
select is((select count(*)::int from public.task_assignments where task_id = :'task_b'), 1,
  'prueba 13: la asignación de B sigue ahí');
select is((select count(*)::int from public.tasks where organization_id = :'org_a'), 0, 'owner_b ve 0 tareas de A');
select is((select count(*)::int from public.task_list where organization_id = :'org_a'), 0, 'owner_b ve 0 filas de A en task_list');
select pg_temp.login_as(:'outsider');
select is((select count(*)::int from public.tasks), 0, 'outsider: 0 tareas');
select is((select count(*)::int from public.task_assignments), 0, 'outsider: 0 asignaciones');
select is((select count(*)::int from public.task_list), 0, 'outsider: 0 filas en task_list');
select pg_temp.login_anon();
select throws_ok('select 1 from public.task_assignments', '42501', null, 'anon: task_assignments denegado');
select throws_ok('select 1 from public.task_list', '42501', null, 'anon: task_list denegado');
select pg_temp.logout();

-- ── 4. Responsables ─────────────────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select lives_ok(format($$insert into public.task_assignments (organization_id, task_id, user_id) values (%L, %L, %L)$$,
                       :'org_a', :'task_cotizacion', :'admin_a'), 'member_a asigna una tarea a admin_a');
select lives_ok(format($$insert into public.task_assignments (organization_id, task_id, user_id) values (%L, %L, %L)$$,
                       :'org_a', :'task_cotizacion', :'member_a'), 'una tarea puede tener varios responsables');
select is((select assigned_by from public.task_assignments where task_id = :'task_cotizacion' and user_id = :'admin_a'),
  :'member_a'::uuid, 'assigned_by es quien asignó');
select throws_ok(format($$insert into public.task_assignments (organization_id, task_id, user_id) values (%L, %L, %L)$$,
                        :'org_a', :'task_cotizacion', :'owner_b'),
  '23503', null, 'prueba 15: no se asigna a alguien de otro negocio');
select throws_ok(format($$insert into public.task_assignments (organization_id, task_id, user_id) values (%L, %L, %L)$$,
                        :'org_a', :'task_cotizacion', :'outsider'),
  '23503', null, 'no se asigna a alguien sin negocio');
select throws_ok(format($$insert into public.task_assignments (organization_id, task_id, user_id) values (%L, %L, %L)$$,
                        :'org_a', :'task_cotizacion', :'admin_a'),
  '23505', null, 'la misma persona no se asigna dos veces');
select throws_ok(format($$insert into public.task_assignments (organization_id, task_id, user_id, assigned_by) values (%L, %L, %L, %L)$$,
                        :'org_a', :'task_ana', :'member_a', :'owner_a'),
  '42501', null, 'prueba 17: no se asigna a nombre de otra persona');
select throws_ok(format($$update public.task_assignments set user_id = %L where task_id = %L$$, :'owner_a', :'task_cotizacion'),
  '42501', null, 'las asignaciones no se editan (se quitan y se vuelven a crear)');
select results_eq(format($$select assignee_ids from public.task_list where id = %L$$, :'task_cotizacion'),
  format($$values (array[%L, %L]::uuid[])$$, :'admin_a', :'member_a'), 'task_list trae los responsables en orden');
select is((select count(*)::int from public.task_list where assignee_ids @> array[(select auth.uid())]), 1,
  '"Mis tareas" se filtra con assignee_ids');
select lives_ok(format($$delete from public.task_assignments where task_id = %L and user_id = %L$$, :'task_cotizacion', :'member_a'),
  'member_a quita un responsable');
select is((select count(*)::int from public.task_assignments where task_id = :'task_cotizacion'), 1, 'la asignación se quitó');

-- Con la oportunidad en la papelera, un member no ve ni toca sus asignaciones.
select pg_temp.login_as(:'admin_a');
insert into public.task_assignments (organization_id, task_id, user_id)
  select :'org_a', id, :'member_a' from public.tasks where title = 'Revisar frenos';
update public.leads set deleted_at = now() where id = :'lead_frenos';
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.task_assignments a join public.tasks t on t.id = a.task_id
           where t.title = 'Revisar frenos'), 0, 'member_a no ve asignaciones de una tarea oculta');
select is((select count(*)::int from public.task_assignments where user_id = (select auth.uid())), 0,
  'ni las propias, si la tarea está oculta');
delete from public.task_assignments where user_id = (select auth.uid());
select pg_temp.login_as(:'admin_a');
select is((select count(*)::int from public.task_assignments a join public.tasks t on t.id = a.task_id
           where t.title = 'Revisar frenos'), 1, 'member_a no quitó la asignación de una tarea oculta');
select pg_temp.logout();
select id as task_frenos from public.tasks where title = 'Revisar frenos' \gset
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.task_assignments (organization_id, task_id, user_id) values (%L, %L, %L)$$,
                        :'org_a', :'task_frenos', :'admin_a'),
  '42501', null, 'member_a no asigna una tarea de una oportunidad en la papelera');
select pg_temp.logout();

-- Si alguien sale del negocio, deja de ser responsable de sus tareas (sin tocar las tareas).
delete from public.organization_members where organization_id = :'org_a' and user_id = :'admin_a';
select is((select count(*)::int from public.task_assignments where user_id = :'admin_a'), 0,
  'al salir del negocio se quitan sus asignaciones');
select ok(pg_temp.task_id('Enviar cotización') is not null, 'la tarea sigue ahí');
insert into public.organization_members (organization_id, user_id, role, invited_by)
  values (:'org_a', :'admin_a', 'admin', :'owner_a');

-- Borrar una tarea borra sus asignaciones; borrar la oportunidad (físicamente) borra sus tareas.
insert into public.task_assignments (organization_id, task_id, user_id, assigned_by)
  values (:'org_a', :'task_ana', :'member_a', :'member_a');
delete from public.tasks where id = :'task_ana';
select is((select count(*)::int from public.task_assignments where task_id = :'task_ana'), 0,
  'borrar la tarea borra sus asignaciones');
delete from public.leads where id = :'lead_frenos';
select is((select count(*)::int from public.tasks where title = 'Revisar frenos'), 0,
  'borrar físicamente la oportunidad borra sus tareas');

-- ── 5. Borrar tareas según el rol (prueba 35) ───────────────────────────────
select pg_temp.login_as(:'admin_a');
insert into public.tasks (organization_id, title, lead_id) values (:'org_a', 'De admin', :'lead_afinacion');
select pg_temp.login_as(:'member_a');
insert into public.tasks (organization_id, title, contact_id) values (:'org_a', 'De member', :'contact_ana');
delete from public.tasks where title = 'De admin';
select ok(pg_temp.task_id('De admin') is not null, 'prueba 35: member_a NO borra una tarea creada por admin_a');
select lives_ok($$delete from public.tasks where title = 'De member'$$, 'member_a borra la suya');
select ok(pg_temp.task_id('De member') is null, 'prueba 35: member_a SÍ borra una tarea que él creó');
select pg_temp.login_as(:'owner_a');
delete from public.tasks where title = 'De admin';
select ok(pg_temp.task_id('De admin') is null, 'prueba 35: owner_a borra una tarea de admin_a');
select pg_temp.login_as(:'admin_a');
delete from public.tasks where title = 'Enviar cotización';
select ok(pg_temp.task_id('Enviar cotización') is null, 'prueba 35: admin_a borra una tarea de member_a');
select pg_temp.logout();

-- ── 6. RPC create_task / update_task (todo o nada) ──────────────────────────
select pg_temp.login_as(:'member_a');
select lives_ok(format($$select public.create_task(%L, 'Con responsables', 'Detalle', now() + interval '1 day', 'high', null, %L, array[%L, %L]::uuid[])$$,
                       :'org_a', :'lead_afinacion', :'admin_a', :'member_a'),
  'create_task crea la tarea con sus responsables');
select results_eq($$select priority, description, lead_id is not null, created_by from public.tasks where title = 'Con responsables'$$,
  format($$values ('high'::text, 'Detalle'::text, true, %L::uuid)$$, :'member_a'), 'create_task guarda los datos y el autor');
select results_eq($$select array_agg(user_id order by user_id), array_agg(distinct assigned_by)
                    from public.task_assignments where task_id = pg_temp.task_id('Con responsables')$$,
  format($$values (array[%L, %L]::uuid[], array[%L]::uuid[])$$, :'admin_a', :'member_a', :'member_a'),
  'create_task asigna a cada responsable a nombre de quien llama');
select throws_ok(format($$select public.create_task(%L, 'Asignada a B', null, null, 'normal', null, null, array[%L]::uuid[])$$,
                        :'org_a', :'owner_b'),
  '23503', null, 'create_task no asigna a alguien de otro negocio');
select ok(pg_temp.task_id('Asignada a B') is null, 'y no deja la tarea a medias');
select throws_ok(format($$select public.create_task(%L, 'En B', null, null, 'normal', null, null, '{}'::uuid[])$$, :'org_b'),
  '42501', null, 'create_task no crea tareas en otro negocio');
select throws_ok(format($$select public.create_task(%L, 'Con contacto de B', null, null, 'normal', %L, null, '{}'::uuid[])$$,
                        :'org_a', :'contact_carla'),
  '42501', null, 'create_task no liga un contacto de otro negocio');
select lives_ok(format($$select public.update_task(%L, 'Con responsables (editada)', '', null, 'low', array[%L]::uuid[])$$,
                       pg_temp.task_id('Con responsables'), :'admin_a'),
  'update_task edita la tarea y cambia sus responsables');
select results_eq($$select title, priority, description, due_at from public.tasks where title = 'Con responsables (editada)'$$,
  $$values ('Con responsables (editada)'::text, 'low'::text, null::text, null::timestamptz)$$,
  'update_task guarda los cambios (descripción vacía = sin descripción)');
select results_eq($$select array_agg(user_id) from public.task_assignments where task_id = pg_temp.task_id('Con responsables (editada)')$$,
  format($$values (array[%L]::uuid[])$$, :'admin_a'), 'update_task deja exactamente los responsables elegidos');
select throws_ok(format($$select public.update_task(%L, 'Hackeada', null, null, 'low', array[%L]::uuid[])$$,
                        pg_temp.task_id('Con responsables (editada)'), :'owner_b'),
  '23503', null, 'update_task no asigna a alguien de otro negocio');
select is((select title from public.tasks where id = pg_temp.task_id('Con responsables (editada)')), 'Con responsables (editada)',
  'y no deja la edición a medias');
select throws_ok(format($$select public.update_task(%L, 'Hackeada', null, null, 'low', '{}'::uuid[])$$, :'task_b'),
  'P0001', 'Esta tarea ya no está disponible.', 'update_task no edita tareas de otro negocio');
select lives_ok(format($$select public.update_task(%L, 'Con responsables (editada)', null, null, 'low', '{}'::uuid[])$$,
                       pg_temp.task_id('Con responsables (editada)')), 'update_task puede dejarla sin responsables');
select is((select count(*)::int from public.task_assignments where task_id = pg_temp.task_id('Con responsables (editada)')), 0,
  'sin responsables');
select pg_temp.login_anon();
select throws_ok(format($$select public.create_task(%L, 'x', null, null, 'normal', null, null, '{}'::uuid[])$$, :'org_a'),
  '42501', null, 'anon no ejecuta create_task');
select pg_temp.logout();

select * from finish();
rollback;
