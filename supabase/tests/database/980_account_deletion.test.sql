-- Borrado completo de una cuenta (cancelación ARCO y cuentas de prueba), 2026-11-18.
-- El botón "Delete user" del panel de Supabase falla con una cuenta propietaria: el trigger
-- ensure_owner_remains no deja un negocio sin dueño. private.delete_account() borra primero los negocios donde
-- la cuenta es la dueña (con todos sus datos), la quita de los demás (que se quedan con sus datos), limpia sus
-- datos personales de las bitácoras y deja en public.account_deletions un registro sin datos personales.
-- private.account_deletion_preview() muestra antes qué se va a borrar, sin cambiar nada.
begin;
\ir _fixtures.psql

select plan(64);

-- ── Escenario ───────────────────────────────────────────────────────────────
-- target  "Bruna Borrable": dueña de "Negocio T1" (con member_a como miembro y datos) y de "Negocio T2" (vacío);
--         admin de "Org C" (de outsider), donde creó, borró, completó y asignó cosas e invitó a alguien.
--         Tiene una invitación aceptada en Org C y una pendiente en Org B, a su correo.
-- lonely  cuenta sin negocios.
\set target 'fddddddd-0000-4000-8000-000000000001'
\set lonely 'fddddddd-0000-4000-8000-000000000002'
\set target_email 'borrar.bruna@example.com'
\set target_name 'Bruna Borrable'

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  (:'target', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', :'target_email', now(),
   '{"provider":"email","providers":["email"]}', json_build_object('full_name', :'target_name'), now(), now()),
  (:'lonely', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'borrar.sola@example.com',
   now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Solita Borrable"}', now(), now());

-- Bitácora de Auth (GoTrue escribe ahí los inicios de sesión): una de target y una de outsider.
insert into auth.audit_log_entries (instance_id, id, payload, created_at, ip_address) values
  ('00000000-0000-0000-0000-000000000000', gen_random_uuid(),
   json_build_object('action', 'login', 'actor_id', :'target', 'actor_username', :'target_email'), now(), '10.0.0.1'),
  ('00000000-0000-0000-0000-000000000000', gen_random_uuid(),
   json_build_object('action', 'user_deleted', 'actor_id', '00000000-0000-0000-0000-000000000000',
                     'traits', json_build_object('user_id', :'target', 'user_email', :'target_email')), now(), ''),
  ('00000000-0000-0000-0000-000000000000', gen_random_uuid(),
   json_build_object('action', 'login', 'actor_id', :'outsider', 'actor_username', 'test.outsider@example.com'),
   now(), '10.0.0.2');

-- Negocios de target.
select pg_temp.login_as(:'target');
select public.create_organization('Negocio T1') as org_t1 \gset
select public.create_organization('Negocio T2') as org_t2 \gset
select pg_temp.logout();
select id as pipeline_t1 from public.pipelines where organization_id = :'org_t1' \gset
select id as stage_t1 from public.pipeline_stages where pipeline_id = :'pipeline_t1' and position = 0 \gset
insert into public.organization_members (organization_id, user_id, role, invited_by)
values (:'org_t1', :'member_a', 'member', :'target');

select pg_temp.login_as(:'target');
insert into public.contacts (organization_id, first_name, email) values
  (:'org_t1', 'Cliente T1', 'cliente.t1@example.com'),
  (:'org_t1', 'Cliente T1 borrado', null);
select id as c_t1 from public.contacts where first_name = 'Cliente T1' \gset
select id as c_t1_trash from public.contacts where first_name = 'Cliente T1 borrado' \gset
update public.contacts set deleted_at = now() where id = :'c_t1_trash';
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
values (:'org_t1', :'c_t1', :'pipeline_t1', :'stage_t1', 'Venta T1');
insert into public.activities (organization_id, contact_id, type, body) values (:'org_t1', :'c_t1', 'note', 'Nota T1');
insert into public.tasks (organization_id, title, contact_id) values (:'org_t1', 'Tarea T1', :'c_t1');
select id as task_t1 from public.tasks where title = 'Tarea T1' \gset
insert into public.task_assignments (organization_id, task_id, user_id) values (:'org_t1', :'task_t1', :'member_a');
insert into public.organization_invitations (organization_id, email, role, token_hash)
values (:'org_t1', 'nuevo.t1@example.com', 'member', 'hash-t1-pending');
select pg_temp.logout();

-- Org C, de outsider, con target como admin (entró con una invitación a su correo, escrito con mayúsculas).
select pg_temp.login_as(:'outsider');
select public.create_organization('Org C') as org_c \gset
select pg_temp.logout();
select id as pipeline_c from public.pipelines where organization_id = :'org_c' \gset
select id as stage_c from public.pipeline_stages where pipeline_id = :'pipeline_c' and position = 0 \gset
insert into public.organization_invitations (organization_id, email, role, token_hash, invited_by, accepted_at, accepted_by)
values (:'org_c', 'Borrar.Bruna@Example.com', 'admin', 'hash-c-accepted', :'outsider', now(), :'target');
select id as inv_c_accepted from public.organization_invitations where token_hash = 'hash-c-accepted' \gset
insert into public.organization_members (organization_id, user_id, role, invited_by)
values (:'org_c', :'target', 'admin', :'outsider');

-- Lo que target hizo en Org C: todo esto es del negocio y se queda.
select pg_temp.login_as(:'target');
insert into public.contacts (organization_id, first_name, owner_id) values
  (:'org_c', 'Cliente C de Bruna', :'target'),
  (:'org_c', 'Cliente C que Bruna borró', null);
select id as c_c from public.contacts where first_name = 'Cliente C de Bruna' \gset
select id as c_c_trash from public.contacts where first_name = 'Cliente C que Bruna borró' \gset
update public.contacts set deleted_at = now() where id = :'c_c_trash';
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, owner_id)
values (:'org_c', :'c_c', :'pipeline_c', :'stage_c', 'Venta C', :'target');
insert into public.activities (organization_id, contact_id, type, body) values (:'org_c', :'c_c', 'note', 'Nota de Bruna');
insert into public.tasks (organization_id, title) values (:'org_c', 'Tarea C de Bruna');
select id as task_c from public.tasks where title = 'Tarea C de Bruna' \gset
insert into public.task_assignments (organization_id, task_id, user_id) values (:'org_c', :'task_c', :'target');
update public.tasks set status = 'done' where id = :'task_c';
insert into public.organization_invitations (organization_id, email, role, token_hash)
values (:'org_c', 'invitado.c@example.com', 'member', 'hash-c-by-target');
select pg_temp.logout();
select pg_temp.login_as(:'outsider');
insert into public.contacts (organization_id, first_name) values (:'org_c', 'Cliente C de outsider');
select pg_temp.logout();

-- Invitación pendiente a su correo en Org B.
insert into public.organization_invitations (organization_id, email, role, token_hash, invited_by)
values (:'org_b', :'target_email', 'member', 'hash-b-pending', :'owner_b');

-- Huella de cada negocio que se debe quedar, sin columnas que cambian por el borrado.
create function pg_temp.org_counts(p_org uuid) returns text language sql as $$
  select format('contacts=%s trashed=%s leads=%s notes=%s tasks=%s done=%s',
    (select count(*) from public.contacts where organization_id = p_org),
    (select count(*) from public.contacts where organization_id = p_org and deleted_at is not null),
    (select count(*) from public.leads where organization_id = p_org),
    (select count(*) from public.activities where organization_id = p_org),
    (select count(*) from public.tasks where organization_id = p_org),
    (select count(*) from public.tasks where organization_id = p_org and status = 'done'));
$$;
select pg_temp.org_counts(:'org_a') as counts_a \gset
select pg_temp.org_counts(:'org_b') as counts_b \gset
select pg_temp.org_counts(:'org_c') as counts_c \gset

-- Rastros: tablas de public y auth cuyas filas contienen alguno de los textos (id, correo o nombre).
create function pg_temp.traces(p_needles text[]) returns setof text language plpgsql as $$
declare
  r record;
  v_found boolean;
begin
  for r in select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname in ('public', 'auth') and c.relkind = 'r' order by 1, 2 loop
    execute format('select exists (select 1 from %I.%I t where lower(t::text) like any ($1))', r.nspname, r.relname)
      into v_found using (select array_agg('%' || lower(x) || '%') from unnest(p_needles) x);
    if v_found then
      return next r.nspname || '.' || r.relname;
    end if;
  end loop;
end $$;

-- Entradas de bitácora de un negocio (para ver que el borrado solo agrega el registro mínimo).
select max(id) as audit_before from public.audit_logs \gset

-- ── 1. Estructura y permisos ────────────────────────────────────────────────
select has_table('public', 'account_deletions', '1.1 existe public.account_deletions');
select columns_are('public', 'account_deletions',
  array['id', 'deleted_at', 'reason', 'organizations_deleted', 'memberships_removed'],
  '1.2 el registro de cancelaciones no tiene columnas con datos personales');
select ok((select relrowsecurity from pg_class where oid = 'public.account_deletions'::regclass),
  '1.3 account_deletions tiene RLS');
select is(
  (select count(*)::int from (values ('anon'), ('authenticated')) r(role)
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(name)
   where has_table_privilege(r.role, 'public.account_deletions', p.name)),
  0, '1.4 ni anon ni authenticated tienen privilegios sobre account_deletions');
select has_function('private', 'account_deletion_preview', array['text'], '1.5 existe private.account_deletion_preview(text)');
select has_function('private', 'delete_account', array['text', 'integer', 'text'],
  '1.6 existe private.delete_account(text, integer, text)');
select ok(not (select prosecdef from pg_proc where oid = 'private.account_deletion_preview(text)'::regprocedure)
          and not (select prosecdef from pg_proc where oid = 'private.delete_account(text, integer, text)'::regprocedure),
  '1.7 las dos son security invoker (las ejecuta el dueño de las tablas en el Editor de SQL)');
select ok(not has_function_privilege('anon', 'private.account_deletion_preview(text)', 'execute')
          and not has_function_privilege('authenticated', 'private.account_deletion_preview(text)', 'execute')
          and not has_function_privilege('anon', 'private.delete_account(text, integer, text)', 'execute')
          and not has_function_privilege('authenticated', 'private.delete_account(text, integer, text)', 'execute'),
  '1.8 ni anon ni authenticated las pueden ejecutar');

select pg_temp.login_as(:'target');
select throws_ok(format('select * from private.delete_account(%L, 2, %L)', :'target_email', 'arco_request'),
  '42501', null, '1.9 la propia cuenta no se puede borrar a sí misma por la API');
select throws_ok(format('select * from private.account_deletion_preview(%L)', :'target_email'),
  '42501', null, '1.10 ni ver la vista previa');
select pg_temp.logout();

-- ── 2. Causa del error del panel ────────────────────────────────────────────
-- "Delete user" en el panel hace `delete from auth.users`. Con una cuenta propietaria, la cascada borra su
-- membresía de owner y ensure_owner_remains lo rechaza: "Database error deleting user".
select throws_ok(format('delete from auth.users where id = %L', :'target'), 'P0001',
  'El negocio debe tener un propietario. Transfiere la propiedad antes de quitarlo o cambiar su rol.',
  '2.1 borrar directo una cuenta propietaria falla (el error que mostró el panel)');
select ok(exists (select 1 from auth.users where id = :'target') and exists (select 1 from public.organizations where id = :'org_t1'),
  '2.2 y no borra nada');

-- ── 3. Vista previa ─────────────────────────────────────────────────────────
select results_eq(
  format('select item, name from private.account_deletion_preview(%L)', '  BORRAR.Bruna@Example.com '),
  $$ values ('Cuenta que se borra', 'borrar.bruna@example.com'),
            ('Negocio que se borra con todos sus datos', 'Negocio T1'),
            ('Negocio que se borra con todos sus datos', 'Negocio T2'),
            ('Negocio del que solo sale', 'Org C'),
            ('Para confirmar', 'Negocios que se borran: 2') $$,
  '3.1 la vista previa lista la cuenta, los 2 negocios que se borran y el negocio del que solo sale');
select is(
  (select detail from private.account_deletion_preview(:'target_email') where name = 'Negocio T1'),
  '1 contacto activo y 1 en la papelera, 1 oportunidad, 1 tarea. Otras personas que pierden acceso: 1.',
  '3.2 dice qué datos tiene cada negocio que se borra y cuántas personas más pierden acceso');
select is(
  (select detail from private.account_deletion_preview(:'target_email') where name = 'Org C'),
  'Su rol: Administrador. El negocio y sus datos se quedan.',
  '3.3 dice el rol en el negocio del que solo sale');
select throws_ok($$ select * from private.account_deletion_preview('nadie@example.com') $$, 'P0002',
  'No hay ninguna cuenta con el correo nadie@example.com.', '3.4 un correo que no existe da un error claro');
select is(pg_temp.org_counts(:'org_t1'), 'contacts=2 trashed=1 leads=1 notes=1 tasks=1 done=0',
  '3.5 la vista previa no cambia nada');

-- ── 4. Protecciones ─────────────────────────────────────────────────────────
select throws_ok(format('select * from private.delete_account(%L, 1, %L)', :'target_email', 'arco_request'), 'P0001',
  'La vista previa ya no coincide: se borrarían 2 negocios y escribiste 1. Vuelve a revisar la vista previa.',
  '4.1 si el número de negocios no coincide con la vista previa, no borra');
select throws_ok(format('select * from private.delete_account(%L, null, %L)', :'target_email', 'arco_request'), 'P0001',
  'Escribe cuántos negocios se borran, como lo dice la vista previa.', '4.2 el número es obligatorio');
select throws_ok(format('select * from private.delete_account(%L, 2, %L)', :'target_email', 'porque si'), 'P0001',
  'El motivo debe ser ''arco_request'' (solicitud de cancelación), ''service_ended'' (terminó el servicio y pasaron los 30 días para exportar) o ''test_account'' (cuenta de prueba).',
  '4.3 el motivo solo puede ser uno de los tres');
select throws_ok($$ select * from private.delete_account('nadie@example.com', 0, 'arco_request') $$, 'P0002',
  'No hay ninguna cuenta con el correo nadie@example.com.', '4.4 un correo que no existe no borra nada');
select throws_ok($$ select * from private.delete_account('   ', 0, 'arco_request') $$, 'P0002',
  null, '4.5 un correo vacío no borra nada');
select ok(exists (select 1 from auth.users where id = :'target')
          and (select count(*) from public.organization_members where user_id = :'target') = 3
          and (select count(*) from public.account_deletions) = 0,
  '4.6 después de los intentos fallidos todo sigue igual');

-- ── 5. Dueña de 2 negocios y admin de otro ──────────────────────────────────
select results_eq(
  format('select organizations_deleted, memberships_removed from private.delete_account(%L, 2, %L)',
         '  BORRAR.Bruna@Example.com ', 'arco_request'),
  $$ values (2, 1) $$, '5.1 borra la cuenta: 2 negocios borrados y 1 negocio del que sale');

select ok(not exists (select 1 from auth.users where id = :'target'), '5.2 la cuenta ya no existe en Auth');
select ok(not exists (select 1 from public.profiles where id = :'target'), '5.3 su perfil ya no existe');
select ok(not exists (select 1 from public.organizations where id in (:'org_t1', :'org_t2')),
  '5.4 sus 2 negocios ya no existen');
select is(
  (select coalesce(array_agg(t order by t), '{}') from pg_temp.traces(array[:'org_t1', :'org_t2']) t),
  '{}'::text[], '5.5 no queda ninguna fila de sus negocios en ninguna tabla (contactos, papelera, bitácora, uso…)');
select ok(exists (select 1 from public.profiles where id = :'member_a')
          and (select array_agg(organization_id) from public.organization_members where user_id = :'member_a')
              = array[:'org_a'::uuid],
  '5.6 member_a, que era miembro de Negocio T1, conserva su cuenta y su otro negocio');
select ok(exists (select 1 from public.organizations where id = :'org_c'), '5.7 Org C sigue existiendo');
select is((select array_agg(user_id::text || ':' || role) from public.organization_members where organization_id = :'org_c'),
  array[:'outsider' || ':owner'], '5.8 en Org C solo queda su dueño');
select is(pg_temp.org_counts(:'org_c'), :'counts_c',
  '5.9 Org C conserva todos sus contactos (también en la papelera), oportunidades, notas y tareas');
select is((select count(*)::int from public.contacts where organization_id = :'org_c' and created_by is null), 2,
  '5.10 lo que creó target en Org C queda sin autor');
select ok((select deleted_at is not null and deleted_by is null from public.contacts where id = :'c_c_trash'),
  '5.11 el contacto que borró sigue en la papelera, sin quién lo borró');
select ok((select owner_id is null from public.contacts where id = :'c_c')
          and (select owner_id is null from public.leads where organization_id = :'org_c'),
  '5.12 su contacto y su oportunidad en Org C quedan sin responsable');
select ok((select status = 'done' and completed_by is null and completed_at is not null from public.tasks where id = :'task_c')
          and not exists (select 1 from public.task_assignments where task_id = :'task_c'),
  '5.13 su tarea sigue completada y ya no tiene asignada a target');
select is((select revoked_at is not null from public.organization_invitations where token_hash = 'hash-c-by-target'), true,
  '5.14 la invitación pendiente que target creó en Org C queda cancelada');
select ok(not exists (select 1 from public.organization_invitations where token_hash in ('hash-c-accepted', 'hash-b-pending')),
  '5.15 las invitaciones a su correo (la aceptada en Org C y la pendiente en Org B) se borran');
select is(pg_temp.org_counts(:'org_a'), :'counts_a', '5.16 Org A no cambia');
select is(pg_temp.org_counts(:'org_b'), :'counts_b', '5.17 Org B no cambia');
select is((select count(*)::int from auth.audit_log_entries where payload ->> 'actor_id' = :'outsider'), 1,
  '5.18 la bitácora de Auth de otras cuentas se queda');
select is(
  (select coalesce(array_agg(t order by t), '{}') from pg_temp.traces(array[:'target', :'target_email', :'target_name']) t),
  '{}'::text[], '5.19 no queda su id, su correo ni su nombre en ninguna tabla de public ni de auth');
select is(
  (select array_agg(a.action || ' ' || a.table_name || ' ' || coalesce(a.subject_label, '-') || ' ' || coalesce(a.actor_label, '-')
                    order by a.id)
   from public.audit_logs a where a.organization_id = :'org_c' and a.id > :audit_before),
  array['member_remove organization_members Cuenta eliminada -',
        'invitation_revoke organization_invitations invitado.c@example.com -'],
  '5.20 en la bitácora de Org C el borrado solo agrega que se quitó a una cuenta eliminada (y la invitación que ella había creado)');
select is(
  (select coalesce(array_agg(o.name || ': ' || a.action || ' ' || a.table_name), '{}') from public.audit_logs a
   join public.organizations o on o.id = a.organization_id where a.id > :audit_before and a.organization_id <> :'org_c'),
  '{}'::text[], '5.21 en los demás negocios la bitácora no cambia');
select is((select actor_label from public.audit_logs where organization_id = :'org_c' and table_name = 'contacts'
           and action = 'insert' and record_id = :'c_c'),
  'Cuenta eliminada', '5.22 lo que hizo en Org C aparece hecho por "Cuenta eliminada"');
select is((select subject_label from public.audit_logs where organization_id = :'org_c' and action = 'member_join'
           and id <= :audit_before and table_name = 'organization_members' and record_id = 'cuenta-eliminada'),
  'Cuenta eliminada', '5.23 su entrada al equipo de Org C aparece como "Cuenta eliminada"');
select results_eq(
  $$ select reason, organizations_deleted, memberships_removed, deleted_at = now() from public.account_deletions $$,
  $$ values ('arco_request', 2, 1, true) $$, '5.24 queda un solo registro de la cancelación, sin datos personales');

-- ── 6. Solo miembro: se quita de su negocio y el negocio se queda ───────────
select results_eq(
  format('select item, name, detail from private.account_deletion_preview(%L)', 'test.member.a@example.com'),
  $$ values ('Cuenta que se borra', 'test.member.a@example.com', 'Nombre: Member A.'),
            ('Negocio del que solo sale', 'Org A', 'Su rol: Miembro. El negocio y sus datos se quedan.'),
            ('Para confirmar', 'Negocios que se borran: 0', 'Escribe 0 en el paso siguiente.') $$,
  '6.1 la vista previa de un miembro no borra ningún negocio');
select pg_temp.login_as(:'member_a');
insert into public.tasks (organization_id, title) values (:'org_a', 'Tarea de member_a');
select pg_temp.logout();
select pg_temp.org_counts(:'org_a') as counts_a \gset
select max(id) as audit_before from public.audit_logs \gset
select results_eq(
  format('select organizations_deleted, memberships_removed from private.delete_account(%L, 0, %L)',
         'test.member.a@example.com', 'test_account'),
  $$ values (0, 1) $$, '6.2 borra la cuenta del miembro');
select is(pg_temp.org_counts(:'org_a'), :'counts_a', '6.3 Org A conserva todos sus datos, también la tarea que creó');
select is((select array_agg(role order by role) from public.organization_members where organization_id = :'org_a'),
  array['admin', 'owner'], '6.4 Org A conserva a su dueño y a su admin');
select is(
  (select coalesce(array_agg(t order by t), '{}')
   from pg_temp.traces(array[:'member_a', 'test.member.a@example.com', 'Member A (']) t),
  '{}'::text[], '6.5 no queda rastro de la cuenta del miembro');
select is(
  (select array_agg(action || ' ' || coalesce(subject_label, '-') order by id) from public.audit_logs where id > :audit_before),
  array['member_remove Cuenta eliminada'], '6.6 la bitácora de Org A solo registra que se quitó a una cuenta eliminada');

-- ── 7. Cuenta sin negocios ──────────────────────────────────────────────────
select results_eq(
  $$ select organizations_deleted, memberships_removed from private.delete_account('borrar.sola@example.com', 0, 'test_account') $$,
  $$ values (0, 0) $$, '7.1 borra una cuenta sin negocios');
select ok(not exists (select 1 from auth.users where id = :'lonely') and not exists (select 1 from public.profiles where id = :'lonely'),
  '7.2 la cuenta y su perfil ya no existen');

-- ── 8. Sin huérfanos al final ───────────────────────────────────────────────
select is((select count(*)::int from public.organizations o
           where not exists (select 1 from public.organization_members m where m.organization_id = o.id and m.role = 'owner')),
  0, '8.1 todo negocio que queda tiene dueño');
select is((select count(*)::int from public.profiles p where not exists (select 1 from auth.users u where u.id = p.id)),
  0, '8.2 ningún perfil sin cuenta');
select is((select count(*)::int from auth.identities i where not exists (select 1 from auth.users u where u.id = i.user_id)),
  0, '8.3 ninguna identidad de Auth sin cuenta');
select is((select count(*)::int from public.audit_logs a
           where a.actor_id is null and a.actor_label is not null and a.actor_label <> 'Cuenta eliminada'),
  0, '8.4 ninguna entrada de bitácora con el nombre de alguien que ya no tiene cuenta');
select is((select count(*)::int from public.usage_events e
           where e.metadata ? 'record_id' and e.metadata ->> 'record_id' in (:'target', :'member_a', :'lonely')),
  0, '8.5 los eventos de uso no conservan el id de las cuentas borradas');
select results_eq(
  $$ select reason, organizations_deleted, memberships_removed from public.account_deletions order by id $$,
  $$ values ('arco_request', 2, 1), ('test_account', 0, 1), ('test_account', 0, 0) $$,
  '8.6 un registro por cancelación, en orden');
select is(
  (select coalesce(array_agg(t order by t), '{}')
   from pg_temp.traces(array['borrar.sola@example.com', 'Solita Borrable', :'lonely']) t),
  '{}'::text[], '8.7 no queda rastro de la cuenta sin negocios');

-- ── 9. Lo que no se toca ────────────────────────────────────────────────────
select ok(exists (select 1 from auth.users where id = :'owner_a') and exists (select 1 from auth.users where id = :'admin_a')
          and exists (select 1 from auth.users where id = :'owner_b') and exists (select 1 from auth.users where id = :'outsider'),
  '9.1 las demás cuentas siguen existiendo');
select is((select count(*)::int from public.organizations where id in (:'org_a', :'org_b', :'org_c')), 3,
  '9.2 los negocios de otras personas siguen existiendo');

select * from finish();
rollback;
