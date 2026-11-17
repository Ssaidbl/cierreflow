-- Tareas: quién las borra y cómo se completan
-- (docs/SECURITY.md §6, prueba 35; decisión del usuario del 2026-11-17:
--  un Member solo borra las tareas que creó; Owner y Admin borran cualquiera).
begin;
\ir _fixtures.psql

select plan(21);

create function pg_temp.task_exists(p_title text) returns boolean language sql as $$
  select exists (select 1 from public.tasks where title = p_title)
$$;

-- Cada quien crea tareas en la Org A (como lo haría desde la app).
select pg_temp.login_as(:'owner_a');
insert into public.tasks (organization_id, title) values (:'org_a', 'De owner 1'), (:'org_a', 'De owner 2');
select pg_temp.login_as(:'admin_a');
insert into public.tasks (organization_id, title) values (:'org_a', 'De admin 1'), (:'org_a', 'De admin 2');
select pg_temp.login_as(:'member_a');
select lives_ok(format($$insert into public.tasks (organization_id, title, due_at, priority)
                         values (%L, 'De member 1', now() + interval '1 day', 'high'), (%L, 'De member 2', null, 'low')$$,
                       :'org_a', :'org_a'), 'member_a crea tareas');
select pg_temp.login_as(:'owner_b');
insert into public.tasks (organization_id, title) values (:'org_b', 'De owner B');
select pg_temp.logout();
select is((select created_by from public.tasks where title = 'De member 1'), :'member_a'::uuid,
  'created_by se llena solo con quien la creó');

-- ── Member: solo borra las suyas ────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
delete from public.tasks where title = 'De admin 1';
delete from public.tasks where title = 'De owner 1';
delete from public.tasks where title = 'De owner B';
select pg_temp.logout();
select ok(pg_temp.task_exists('De admin 1'), 'member_a NO borra una tarea creada por admin_a');
select ok(pg_temp.task_exists('De owner 1'), 'member_a NO borra una tarea creada por owner_a');
select ok(pg_temp.task_exists('De owner B'), 'member_a NO borra tareas de la Org B');

select pg_temp.login_as(:'member_a');
delete from public.tasks where title = 'De member 1';
select pg_temp.logout();
select ok(not pg_temp.task_exists('De member 1'), 'member_a SÍ borra una tarea que él creó');

-- Pero sí puede editar y completar cualquier tarea de su organización.
select pg_temp.login_as(:'member_a');
select lives_ok($$update public.tasks set title = 'De admin 1 (editada)' where title = 'De admin 1'$$,
  'member_a edita una tarea de admin_a');
select lives_ok($$update public.tasks set status = 'done' where title = 'De admin 1 (editada)'$$,
  'member_a completa una tarea de admin_a');
select pg_temp.logout();
select results_eq($$select status, completed_by, completed_at is not null from public.tasks where title = 'De admin 1 (editada)'$$,
  format($$values ('done'::text, %L::uuid, true)$$, :'member_a'), 'al completarla se registra quién y cuándo');
select pg_temp.login_as(:'member_a');
update public.tasks set status = 'pending' where title = 'De admin 1 (editada)';
select pg_temp.logout();
select results_eq($$select completed_by, completed_at from public.tasks where title = 'De admin 1 (editada)'$$,
  $$values (null::uuid, null::timestamptz)$$, 'al reabrirla se limpia la fecha de completada');
select pg_temp.login_as(:'member_a');
select throws_ok($$update public.tasks set completed_by = (select auth.uid()) where title = 'De admin 2'$$,
  '42501', null, 'completed_by no se escribe a mano');
select throws_ok($$update public.tasks set status = 'en proceso' where title = 'De admin 2'$$,
  '23514', null, 'estado de tarea inválido');
select throws_ok(format($$insert into public.tasks (organization_id, title) values (%L, '   ')$$, :'org_a'),
  '23514', null, 'título vacío rechazado');

-- ── Admin y Owner: borran cualquiera ────────────────────────────────────────
select pg_temp.login_as(:'admin_a');
delete from public.tasks where title = 'De owner 1';
delete from public.tasks where title = 'De member 2';
select pg_temp.logout();
select ok(not pg_temp.task_exists('De owner 1'), 'admin_a borra una tarea de owner_a');
select ok(not pg_temp.task_exists('De member 2'), 'admin_a borra una tarea de member_a');

select pg_temp.login_as(:'owner_a');
delete from public.tasks where title = 'De admin 2';
delete from public.tasks where title = 'De owner B';
select pg_temp.logout();
select ok(not pg_temp.task_exists('De admin 2'), 'owner_a borra una tarea de admin_a');
select ok(pg_temp.task_exists('De owner B'), 'owner_a no borra tareas de la Org B');

-- Un member que ya no pertenece al negocio no borra nada, aunque sea el autor.
select pg_temp.login_as(:'member_a');
insert into public.tasks (organization_id, title) values (:'org_a', 'De ex miembro');
select pg_temp.logout();
delete from public.organization_members where organization_id = :'org_a' and user_id = :'member_a';
select pg_temp.login_as(:'member_a');
delete from public.tasks where title = 'De ex miembro';
select pg_temp.logout();
select ok(pg_temp.task_exists('De ex miembro'), 'un ex miembro no borra la tarea que creó');

-- Si se borra la cuenta del autor, sus tareas quedan sin autor (la FK pone null) y nada se rompe.
select lives_ok(format($$delete from auth.users where id = %L$$, :'member_a'), 'se puede borrar la cuenta de quien creó tareas');
select is((select created_by from public.tasks where title = 'De ex miembro'), null::uuid, 'la tarea queda sin autor');

-- Eventos de uso.
select is((select count(*)::int from public.usage_events where organization_id = :'org_a' and event_type = 'task.created'),
  7, 'cada tarea creada registra un evento de uso');

select * from finish();
rollback;
