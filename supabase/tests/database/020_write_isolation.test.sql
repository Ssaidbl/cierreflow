-- Escritura cruzada y permisos de edición (docs/SECURITY.md §6, pruebas 12 a 17, 20, 25 y 29).
begin;
\ir _fixtures.psql

select plan(46);

insert into public.tasks (id, organization_id, title, created_by) values
  ('aaaaaaaa-1111-4000-8000-000000000001', :'org_a', 'Tarea A', :'member_a'),
  ('bbbbbbbb-1111-4000-8000-000000000001', :'org_b', 'Tarea B', :'owner_b');

-- 12. No se puede insertar con organization_id de otra organización.
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.tasks (organization_id, title) values (%L, 'x')$$, :'org_b'),
  '42501', null, 'member_a no inserta tareas en B');
select pg_temp.login_as(:'admin_a');
select throws_ok(format($$insert into public.pipeline_stages (organization_id, pipeline_id, name, position)
                          values (%L, %L, 'x', 10)$$, :'org_b', :'pipeline_b'),
  '42501', null, 'admin_a no inserta etapas en B');
select throws_ok(format($$insert into public.organization_invitations (organization_id, email, role, token_hash)
                          values (%L, 'x@example.com', 'member', 'h')$$, :'org_b'),
  '42501', null, 'admin_a no crea invitaciones en B');
select pg_temp.login_as(:'outsider');
select throws_ok(format($$insert into public.tasks (organization_id, title) values (%L, 'x')$$, :'org_a'),
  '42501', null, 'outsider no inserta tareas en A');

-- 13. Actualizar o borrar filas de otra organización afecta 0 filas.
select pg_temp.login_as(:'admin_a');
update public.organizations set name = 'Hackeada' where id = :'org_b';
update public.organization_settings set follow_up_default_days = 99 where organization_id = :'org_b';
update public.pipelines set name = 'Hackeado' where id = :'pipeline_b';
delete from public.pipeline_stages where pipeline_id = :'pipeline_b';
delete from public.organization_members where organization_id = :'org_b';
update public.tasks set title = 'Hackeada' where organization_id = :'org_b';
delete from public.tasks where organization_id = :'org_b';
select pg_temp.logout();
select is((select name from public.organizations where id = :'org_b'), 'Org B', 'B: nombre intacto');
select is((select follow_up_default_days::int from public.organization_settings where organization_id = :'org_b'), 3, 'B: configuración intacta');
select isnt((select name from public.pipelines where id = :'pipeline_b'), 'Hackeado', 'B: embudo intacto');
select is((select count(*)::int from public.pipeline_stages where pipeline_id = :'pipeline_b'), 6, 'B: etapas intactas');
select is((select count(*)::int from public.organization_members where organization_id = :'org_b'), 1, 'B: miembros intactos');
select is((select title from public.tasks where organization_id = :'org_b'), 'Tarea B', 'B: tarea intacta');

-- 14. organization_id no se puede cambiar: privilegio de columna para usuarios…
select pg_temp.login_as(:'member_a');
select throws_ok(format($$update public.tasks set organization_id = %L where organization_id = %L$$, :'org_b', :'org_a'),
  '42501', null, 'member_a no cambia organization_id de una tarea');
select pg_temp.login_as(:'admin_a');
select throws_ok(format($$update public.pipeline_stages set organization_id = %L where id = %L$$, :'org_b', :'stage_a_new'),
  '42501', null, 'admin_a no cambia organization_id de una etapa');
-- …y trigger para cualquiera, incluso con privilegios.
select pg_temp.logout();
select throws_ok(format($$update public.tasks set organization_id = %L where organization_id = %L$$, :'org_b', :'org_a'),
  '42501', null, 'trigger: nadie cambia organization_id');
select throws_ok(format($$update public.tasks set created_by = %L where organization_id = %L$$, :'owner_a', :'org_a'),
  '42501', null, 'trigger: nadie cambia created_by');
select throws_ok(format($$update public.organizations set created_by = %L where id = %L$$, :'admin_a', :'org_a'),
  '42501', null, 'trigger: nadie cambia created_by de una organización');

-- 15. FK compuesta: una etapa de A no puede apuntar a un embudo de B.
select pg_temp.login_as(:'admin_a');
select throws_ok(format($$insert into public.pipeline_stages (organization_id, pipeline_id, name, position)
                          values (%L, %L, 'Cruzada', 10)$$, :'org_a', :'pipeline_b'),
  '23503', null, 'FK compuesta: etapa de A en embudo de B');

-- 16. Nadie se agrega directamente a organization_members.
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.organization_members (organization_id, user_id, role) values (%L, %L, 'member')$$,
  :'org_b', :'member_a'), '42501', null, 'member_a no se agrega a B');
select pg_temp.login_as(:'outsider');
select throws_ok(format($$insert into public.organization_members (organization_id, user_id, role) values (%L, %L, 'member')$$,
  :'org_a', :'outsider'), '42501', null, 'outsider no se agrega a A');

-- 17. No se puede insertar con created_by de otro usuario.
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.tasks (organization_id, title, created_by) values (%L, 'x', %L)$$,
  :'org_a', :'admin_a'), '42501', null, 'member_a no inserta tareas a nombre de otro');
select pg_temp.login_as(:'admin_a');
select throws_ok(format($$insert into public.pipelines (organization_id, name, created_by) values (%L, 'x', %L)$$,
  :'org_a', :'owner_a'), '42501', null, 'admin_a no crea embudos a nombre de otro');

-- 20. member_a no edita datos del negocio ni embudos; admin_a sí.
select pg_temp.login_as(:'member_a');
update public.organizations set name = 'Cambio member' where id = :'org_a';
update public.organization_settings set follow_up_default_days = 7 where organization_id = :'org_a';
update public.pipelines set name = 'Cambio member' where id = :'pipeline_a';
update public.pipeline_stages set name = 'Cambio member' where id = :'stage_a_new';
select throws_ok(format($$insert into public.pipeline_stages (organization_id, pipeline_id, name, position)
                          values (%L, %L, 'Nueva', 10)$$, :'org_a', :'pipeline_a'),
  '42501', null, 'member_a no crea etapas');
select pg_temp.logout();
select is((select name from public.organizations where id = :'org_a'), 'Org A', 'member_a no cambió el negocio');
select is((select follow_up_default_days::int from public.organization_settings where organization_id = :'org_a'), 3,
  'member_a no cambió la configuración');
select isnt((select name from public.pipelines where id = :'pipeline_a'), 'Cambio member', 'member_a no cambió el embudo');
select is((select name from public.pipeline_stages where id = :'stage_a_new'), 'Nuevo', 'member_a no cambió la etapa');

select pg_temp.login_as(:'admin_a');
select lives_ok(format($$update public.organizations set name = 'Taller Renovado', tax_id = 'TDA010101AB1' where id = %L$$, :'org_a'),
  'admin_a edita el negocio');
select lives_ok(format($$update public.organization_settings set follow_up_default_days = 5 where organization_id = %L$$, :'org_a'),
  'admin_a edita la configuración');
select lives_ok(format($$update public.pipeline_stages set name = 'Primer contacto', color = '#22c55e' where id = %L$$, :'stage_a_new'),
  'admin_a edita una etapa');
select lives_ok(format($$insert into public.pipeline_stages (organization_id, pipeline_id, name, position)
                         values (%L, %L, 'Visita', 10)$$, :'org_a', :'pipeline_a'),
  'admin_a crea una etapa abierta');
select throws_ok(format($$insert into public.pipeline_stages (organization_id, pipeline_id, name, stage_type, position)
                          values (%L, %L, 'Otra ganada', 'won', 11)$$, :'org_a', :'pipeline_a'),
  '42501', null, 'admin_a no crea etapas won/lost a mano');
select throws_ok(format($$update public.pipeline_stages set stage_type = 'open' where id = %L$$, :'stage_a_won'),
  '42501', null, 'stage_type no se puede cambiar');
select throws_ok(format($$update public.pipelines set is_default = false where id = %L$$, :'pipeline_a'),
  '42501', null, 'is_default no se puede cambiar');
select pg_temp.logout();
select is((select name from public.organizations where id = :'org_a'), 'Taller Renovado', 'el cambio de admin_a se guardó');

-- Validaciones de datos del negocio.
select pg_temp.login_as(:'admin_a');
select throws_ok(format($$update public.organizations set tax_id = 'INVALIDO' where id = %L$$, :'org_a'),
  '23514', null, 'RFC inválido rechazado');
select throws_ok(format($$update public.organizations set postal_code = '123' where id = %L$$, :'org_a'),
  '23514', null, 'código postal inválido rechazado');
select throws_ok(format($$update public.organizations set business_phone = '5512345678' where id = %L$$, :'org_a'),
  '23514', null, 'teléfono que no está en E.164 rechazado');
select throws_ok(format($$update public.organization_settings set timezone = 'Marte/Base' where organization_id = %L$$, :'org_a'),
  '22023', null, 'zona horaria inexistente rechazada');

-- 25. member_a no cambia su propio rol.
select pg_temp.login_as(:'member_a');
select throws_ok(format($$update public.organization_members set role = 'owner' where user_id = %L$$, :'member_a'),
  '42501', null, 'member_a no cambia su rol con UPDATE');

-- Perfiles: cada quien edita solo el suyo, y nunca el correo.
select lives_ok($$update public.profiles set full_name = 'Member A Editado' where id = (select auth.uid())$$,
  'member_a edita su nombre');
update public.profiles set full_name = 'Hackeado' where id = :'admin_a';
select throws_ok($$update public.profiles set email = 'otro@example.com' where id = (select auth.uid())$$,
  '42501', null, 'member_a no cambia su correo en profiles');
select pg_temp.logout();
select is((select full_name from public.profiles where id = :'admin_a'), 'Admin A', 'member_a no editó el perfil de admin_a');

-- 29. Nadie escribe en plans, organization_subscriptions, usage_events ni audit_logs por la API.
select pg_temp.login_as(:'owner_a');
select throws_ok($$insert into public.plans (code, name) values ('pro', 'Pro')$$, '42501', null, 'owner no crea planes');
select throws_ok(format($$update public.organization_subscriptions set status = 'canceled' where organization_id = %L$$, :'org_a'),
  '42501', null, 'owner no cambia la suscripción');
select throws_ok(format($$insert into public.usage_events (organization_id, event_type) values (%L, 'task.created')$$, :'org_a'),
  '42501', null, 'owner no inserta eventos de uso');
select throws_ok(format($$insert into public.audit_logs (organization_id, action, table_name, record_id) values (%L, 'insert', 'x', 'x')$$, :'org_a'),
  '42501', null, 'owner no inserta en la bitácora');
select throws_ok('delete from public.audit_logs', '42501', null, 'owner no borra la bitácora');

select * from finish();
rollback;
