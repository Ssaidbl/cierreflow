-- Bitácora de auditoría y eventos de uso (docs/DATABASE.md §3.15 y §3.16).
begin;
\ir _fixtures.psql

select plan(12);

-- create_organization deja rastro con el actor correcto.
select results_eq(format($$select actor_id, table_name from public.audit_logs
                          where organization_id = %L and action = 'insert' and table_name = 'organizations'$$, :'org_a'),
  format($$values (%L::uuid, 'organizations'::text)$$, :'owner_a'), 'crear la organización queda registrado con su autor');
select is((select count(*)::int from public.audit_logs
           where organization_id = :'org_a' and action = 'insert' and table_name = 'pipeline_stages'), 6,
  'las 6 etapas por defecto quedan registradas');
select is((select count(*)::int from public.usage_events where organization_id = :'org_a' and event_type = 'member.added'), 3,
  'cada miembro agregado registra un evento de uso (owner, admin y member)');

-- Un update registra solo lo que cambió. En organizations (datos del negocio, personales en una persona física)
-- solo QUÉ campo cambió, sin valores (S9-3, sesión 9); las tablas sin datos personales conservan el valor
-- anterior y el nuevo (910, pruebas 2.12 y 2.13).
select pg_temp.login_as(:'admin_a');
update public.organizations set city = 'Puebla', name = name where id = :'org_a';
select pg_temp.logout();
select is((select changes from public.audit_logs where organization_id = :'org_a' and table_name = 'organizations'
           and action = 'update' order by id desc limit 1),
  '{"city": true}'::jsonb, 'el diff solo contiene las columnas cambiadas (sin valores en el negocio)');
select is((select actor_id from public.audit_logs where organization_id = :'org_a' and table_name = 'organizations'
           and action = 'update' order by id desc limit 1),
  :'admin_a'::uuid, 'el actor es quien hizo el cambio');

-- Un update que no cambia nada no genera registro.
select pg_temp.login_as(:'admin_a');
update public.organizations set city = 'Puebla' where id = :'org_a';
select pg_temp.logout();
select is((select count(*)::int from public.audit_logs where organization_id = :'org_a' and table_name = 'organizations'
           and action = 'update'), 1, 'sin cambios reales no hay registro nuevo');

-- Cambio de rol.
select pg_temp.login_as(:'owner_a');
select public.change_member_role(:'org_a', :'member_a', 'admin');
select pg_temp.logout();
select results_eq(format($$select record_id, changes from public.audit_logs
                          where organization_id = %L and action = 'role_change'$$, :'org_a'),
  format($$values (%L::text, '{"role": ["member", "admin"]}'::jsonb)$$, :'member_a'),
  'el cambio de rol queda como role_change');

-- Quitar a alguien queda como member_remove con sus datos anteriores (sesión 7: acciones explícitas).
select pg_temp.login_as(:'owner_a');
delete from public.organization_members where organization_id = :'org_a' and user_id = :'member_a';
select pg_temp.logout();
select ok(exists (select 1 from public.audit_logs where organization_id = :'org_a' and table_name = 'organization_members'
                  and action = 'member_remove' and record_id = :'member_a' and changes -> 'role' = '["admin", null]'),
  'quitar un miembro queda registrado');

-- Las invitaciones se auditan sin el hash del token.
select pg_temp.login_as(:'owner_a');
select public.create_invitation(:'org_a', 'auditada@example.com', 'member');
select pg_temp.logout();
select ok(exists (select 1 from public.audit_logs where organization_id = :'org_a'
                  and table_name = 'organization_invitations' and action = 'invitation_create'),
  'crear una invitación queda registrado');
select is((select count(*)::int from public.audit_logs where changes ? 'token_hash'), 0,
  'el hash del token nunca se guarda en la bitácora');

-- Las tareas no se auditan (solo eventos de uso).
select pg_temp.login_as(:'admin_a');
insert into public.tasks (organization_id, title) values (:'org_a', 'Llamar al cliente');
select pg_temp.logout();
select is((select count(*)::int from public.audit_logs where table_name = 'tasks'), 0, 'tasks no se audita');
select results_eq(format($$select event_type, actor_id from public.usage_events where organization_id = %L
                          and event_type = 'task.created'$$, :'org_a'),
  format($$values ('task.created'::text, %L::uuid)$$, :'admin_a'), 'crear una tarea registra task.created con su autor');

select * from finish();
rollback;
