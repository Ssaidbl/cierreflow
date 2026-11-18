-- Sesión 7: equipo, invitaciones, límite de usuarios, datos del negocio, editor del embudo y bitácora.
-- docs/SECURITY.md §3, §4 y §6 (pruebas 16, 20–28); docs/DATABASE.md §3.4, §3.5, §3.9 y §3.16.
begin;
\ir _fixtures.psql

select plan(62);

-- ════════════════════════════════════════════════════════════════════════════
-- 1. Bitácora del equipo: cambios de rol, transferencias, salidas y expulsiones
-- ════════════════════════════════════════════════════════════════════════════

select pg_temp.login_as(:'owner_a');
select public.change_member_role(:'org_a', :'member_a', 'admin');
select pg_temp.logout();
select results_eq(
  format($$select action, actor_id, actor_label, record_id, subject_label, changes from public.audit_logs
           where organization_id = %L and action = 'role_change'$$, :'org_a'),
  format($$values ('role_change'::text, %L::uuid, 'Owner A (test.owner.a@example.com)'::text, %L::text,
                   'Member A (test.member.a@example.com)'::text, '{"role": ["member", "admin"]}'::jsonb)$$,
         :'owner_a', :'member_a'),
  '1.1 cambio de rol: acción, autor, persona afectada y diff, con nombres legibles');

select pg_temp.login_as(:'owner_a');
select public.change_member_role(:'org_a', :'member_a', 'member');
select public.transfer_ownership(:'org_a', :'admin_a');
select pg_temp.logout();
select is((select count(*)::int from public.audit_logs where organization_id = :'org_a' and action = 'ownership_transfer'),
  1, '1.2 la transferencia deja exactamente un registro ownership_transfer (por trigger)');
select results_eq(
  format($$select actor_id, record_id, subject_label, changes from public.audit_logs
           where organization_id = %L and action = 'ownership_transfer'$$, :'org_a'),
  format($$values (%L::uuid, %L::text, 'Admin A (test.admin.a@example.com)'::text, '{"role": ["admin", "owner"]}'::jsonb)$$,
         :'owner_a', :'admin_a'),
  '1.3 la transferencia registra quién la hizo y quién es el nuevo propietario');
select is((select count(*)::int from public.audit_logs where organization_id = :'org_a' and action = 'role_change'),
  2, '1.4 la transferencia no agrega registros role_change sueltos (solo los dos cambios de rol explícitos)');

-- Se devuelve la propiedad para el resto de las pruebas.
select pg_temp.login_as(:'admin_a');
select public.transfer_ownership(:'org_a', :'owner_a');

-- Salir del negocio.
select pg_temp.login_as(:'member_a');
delete from public.organization_members where organization_id = :'org_a' and user_id = :'member_a';
select pg_temp.logout();
select results_eq(
  format($$select action, actor_id, subject_label from public.audit_logs
           where organization_id = %L and table_name = 'organization_members' and record_id = %L
             and action in ('member_leave', 'member_remove', 'delete')$$, :'org_a', :'member_a'),
  format($$values ('member_leave'::text, %L::uuid, 'Member A (test.member.a@example.com)'::text)$$, :'member_a'),
  '1.5 salir del negocio queda como member_leave');

-- Quitar a alguien (un admin quita a un member).
insert into public.organization_members (organization_id, user_id, role, invited_by)
values (:'org_a', :'member_a', 'member', :'owner_a');
select pg_temp.login_as(:'admin_a');
delete from public.organization_members where organization_id = :'org_a' and user_id = :'member_a';
select pg_temp.logout();
select ok(exists (select 1 from public.audit_logs where organization_id = :'org_a' and action = 'member_remove'
                  and actor_id = :'admin_a' and record_id = :'member_a'
                  and subject_label = 'Member A (test.member.a@example.com)'),
  '1.6 quitar a alguien queda como member_remove, con quién lo quitó');
select is((select count(*)::int from public.audit_logs
           where table_name = 'organization_members' and action in ('delete', 'insert')), 0,
  '1.7 los movimientos del equipo nunca quedan como insert/delete genéricos');
select ok(exists (select 1 from public.audit_logs where organization_id = :'org_a' and action = 'member_join'
                  and record_id = :'member_a'),
  '1.8 entrar al equipo queda como member_join');

-- ════════════════════════════════════════════════════════════════════════════
-- 2. Invitaciones y límite de usuarios del plan (3 = miembros + invitaciones vigentes)
-- ════════════════════════════════════════════════════════════════════════════
-- Org A ahora: owner_a y admin_a (2 de 3).

select pg_temp.login_as(:'owner_a');
select public.create_invitation(:'org_a', 'Invitada.Uno@Example.com', 'member') as tok_uno \gset
select pg_temp.logout();
select results_eq(
  format($$select action, actor_label, subject_label from public.audit_logs
           where organization_id = %L and table_name = 'organization_invitations' and action = 'invitation_create'$$, :'org_a'),
  $$values ('invitation_create'::text, 'Owner A (test.owner.a@example.com)'::text, 'invitada.uno@example.com'::text)$$,
  '2.1 crear una invitación queda como invitation_create, con el correo invitado');

select pg_temp.login_as(:'owner_a');
select throws_ok(format($$select public.create_invitation(%L, 'otra@example.com', 'member')$$, :'org_a'),
  'P0001', 'Tu plan permite hasta 3 miembros, contando las invitaciones pendientes.',
  '2.2 la RPC respeta el límite: 2 miembros + 1 invitación vigente = 3');
-- El límite está en la base: un INSERT directo (sin la RPC) también se rechaza.
select throws_ok(format($$insert into public.organization_invitations (organization_id, email, role, token_hash)
                          values (%L, 'directa@example.com', 'member', 'hash-directo-1')$$, :'org_a'),
  'P0001', 'Tu plan permite hasta 3 miembros, contando las invitaciones pendientes.',
  '2.3 un INSERT directo también respeta el límite (trigger en la base)');

update public.organization_invitations set revoked_at = now() where email = 'invitada.uno@example.com';
select pg_temp.logout();
select results_eq(
  format($$select action, actor_id, subject_label from public.audit_logs
           where organization_id = %L and action = 'invitation_revoke'$$, :'org_a'),
  format($$values ('invitation_revoke'::text, %L::uuid, 'invitada.uno@example.com'::text)$$, :'owner_a'),
  '2.4 cancelar una invitación queda como invitation_revoke');

select pg_temp.login_as(:'owner_a');
select lives_ok(format($$insert into public.organization_invitations (organization_id, email, role, token_hash)
                         values (%L, 'directa@example.com', 'member', 'hash-directo-1')$$, :'org_a'),
  '2.5 una invitación cancelada libera su lugar');
select throws_ok(format($$insert into public.organization_invitations (organization_id, email, role, token_hash)
                          values (%L, 'directa2@example.com', 'member', 'hash-directo-2')$$, :'org_a'),
  'P0001', 'Tu plan permite hasta 3 miembros, contando las invitaciones pendientes.',
  '2.6 con el lugar ocupado de nuevo, otra invitación directa falla');

-- Una invitación vencida no ocupa lugar.
select pg_temp.logout();
update public.organization_invitations set revoked_at = now() where email = 'directa@example.com';
insert into public.organization_invitations (organization_id, email, role, token_hash, invited_by, expires_at, created_at)
values (:'org_a', 'vencida@example.com', 'member', 'hash-vencida', :'owner_a', now() - interval '1 day', now() - interval '8 days');
select pg_temp.login_as(:'owner_a');
select lives_ok(format($$insert into public.organization_invitations (organization_id, email, role, token_hash)
                         values (%L, 'directa2@example.com', 'member', 'hash-directo-2')$$, :'org_a'),
  '2.7 una invitación vencida no cuenta para el límite');
update public.organization_invitations set revoked_at = now() where email = 'directa2@example.com';

-- Sin oráculo: quien no es owner/admin recibe lo mismo que con la RLS, exista o no el negocio.
select pg_temp.login_as(:'outsider');
select throws_ok(format($$insert into public.organization_invitations (organization_id, email, role, token_hash)
                          values (%L, 'x@example.com', 'member', 'hash-x')$$, :'org_a'),
  '42501', 'new row violates row-level security policy for table "organization_invitations"',
  '2.8 outsider: 42501 al invitar en la Org A');
select throws_ok(format($$insert into public.organization_invitations (organization_id, email, role, token_hash)
                          values (%L, 'x@example.com', 'member', 'hash-x')$$, gen_random_uuid()),
  '42501', 'new row violates row-level security policy for table "organization_invitations"',
  '2.9 outsider: el mismo 42501 con un negocio inventado');
select pg_temp.login_as(:'owner_b');
select throws_ok(format($$insert into public.organization_invitations (organization_id, email, role, token_hash)
                          values (%L, 'x@example.com', 'member', 'hash-x')$$, :'org_a'),
  '42501', 'new row violates row-level security policy for table "organization_invitations"',
  '2.10 owner_b: 42501 al invitar en la Org A');

-- Un admin solo invita como member (también con INSERT directo).
select pg_temp.login_as(:'admin_a');
select throws_ok(format($$insert into public.organization_invitations (organization_id, email, role, token_hash)
                          values (%L, 'admin.nuevo@example.com', 'admin', 'hash-admin')$$, :'org_a'),
  '42501', null, '2.11 admin_a no invita como admin con un INSERT directo');
select throws_ok(format($$select public.create_invitation(%L, 'admin.nuevo@example.com', 'admin')$$, :'org_a'),
  '42501', 'Solo el propietario puede invitar administradores.', '2.12 admin_a no invita como admin con la RPC');
select public.create_invitation(:'org_a', 'test.outsider@example.com', 'member') as tok_out \gset
select ok(:'tok_out' ~ '^[0-9a-f]{64}$', '2.13 admin_a invita como member y recibe el token una sola vez');

-- Un member no ve ni crea invitaciones.
select pg_temp.logout();
insert into public.organization_members (organization_id, user_id, role, invited_by)
values (:'org_b', :'member_a', 'member', :'owner_b');
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.organization_invitations), 0, '2.14 un member no ve invitaciones');
select throws_ok(format($$select public.create_invitation(%L, 'y@example.com', 'member')$$, :'org_b'),
  '42501', 'No tienes permiso para invitar miembros a este negocio.', '2.15 un member no invita');
select pg_temp.logout();
delete from public.organization_members where organization_id = :'org_b' and user_id = :'member_a';

-- Aceptar: el invitado entra con su rol y queda en la bitácora.
select pg_temp.login_anon();
select results_eq(format($$select organization_name, role from public.get_invitation(%L)$$, :'tok_out'),
  $$values ('Org A'::text, 'member'::text)$$, '2.16 get_invitation (anon) muestra solo el negocio y el rol');
select pg_temp.login_as(:'outsider');
select is(public.accept_invitation(:'tok_out'), :'org_a'::uuid, '2.17 el invitado acepta con su correo');
select pg_temp.logout();
select is((select role from public.organization_members where organization_id = :'org_a' and user_id = :'outsider'),
  'member', '2.18 queda en el equipo con el rol de la invitación');
select results_eq(
  format($$select action, actor_id, subject_label from public.audit_logs
           where organization_id = %L and table_name = 'organization_members' and record_id = %L$$, :'org_a', :'outsider'),
  format($$values ('member_join'::text, %L::uuid, 'Outsider (test.outsider@example.com)'::text)$$, :'outsider'),
  '2.19 aceptar queda como member_join');
select ok(exists (select 1 from public.audit_logs where organization_id = :'org_a' and action = 'invitation_accept'
                  and actor_id = :'outsider' and subject_label = 'test.outsider@example.com'),
  '2.20 y como invitation_accept');
-- Org A: owner_a, admin_a, outsider (member). A partir de aquí, outsider es "el member".

-- ════════════════════════════════════════════════════════════════════════════
-- 3. Editor del embudo
-- ════════════════════════════════════════════════════════════════════════════

select pg_temp.login_as(:'admin_a');
select public.add_pipeline_stage(:'pipeline_a', '  Visita técnica ') as stage_visit \gset
select results_eq(format($$select name, stage_type, position from public.pipeline_stages
                          where pipeline_id = %L order by position$$, :'pipeline_a'),
  $$values ('Nuevo'::text, 'open'::text, 0), ('Contactado', 'open', 1), ('Cotización enviada', 'open', 2),
           ('Negociación', 'open', 3), ('Visita técnica', 'open', 4), ('Ganado', 'won', 5), ('Perdido', 'lost', 6)$$,
  '3.1 una etapa nueva queda al final de las abiertas, antes de Ganado y Perdido');
select results_eq(format($$select action, subject_label from public.audit_logs
                          where table_name = 'pipeline_stages' and record_id = %L$$, :'stage_visit'),
  $$values ('insert'::text, 'Visita técnica'::text)$$, '3.2 agregar una etapa queda en la bitácora');
select throws_ok(format($$select public.add_pipeline_stage(%L, 'nuevo')$$, :'pipeline_a'),
  'P0001', 'Ya hay una etapa con ese nombre.', '3.3 no se repite el nombre de una etapa (sin importar mayúsculas)');
select throws_ok(format($$select public.add_pipeline_stage(%L, '   ')$$, :'pipeline_a'),
  '22023', 'Escribe el nombre de la etapa (hasta 60 caracteres).', '3.4 el nombre es obligatorio');

select id as stage_contacted from public.pipeline_stages where pipeline_id = :'pipeline_a' and name = 'Contactado' \gset
select id as stage_quote from public.pipeline_stages where pipeline_id = :'pipeline_a' and name = 'Cotización enviada' \gset
select id as stage_nego from public.pipeline_stages where pipeline_id = :'pipeline_a' and name = 'Negociación' \gset

-- Nadie fuera de Owner/Admin de ESE negocio edita el embudo (mismo mensaje, exista o no).
select pg_temp.login_as(:'owner_b');
select throws_ok(format($$select public.add_pipeline_stage(%L, 'Intrusa')$$, :'pipeline_a'),
  '42501', 'No tienes permiso para editar este embudo.', '3.5 owner_b no agrega etapas a la Org A');
select throws_ok(format($$select public.reorder_pipeline_stages(%L, array[%L, %L, %L, %L, %L]::uuid[])$$,
                        :'pipeline_a', :'stage_visit', :'stage_a_new', :'stage_contacted', :'stage_quote', :'stage_nego'),
  '42501', 'No tienes permiso para editar este embudo.', '3.6 owner_b no reordena la Org A');
select throws_ok(format($$select public.add_pipeline_stage(%L, 'x')$$, gen_random_uuid()),
  '42501', 'No tienes permiso para editar este embudo.', '3.7 un embudo inventado responde lo mismo');
select pg_temp.login_as(:'outsider');
select throws_ok(format($$select public.add_pipeline_stage(%L, 'De member')$$, :'pipeline_a'),
  '42501', 'No tienes permiso para editar este embudo.', '3.8 un member no agrega etapas');
select throws_ok(format($$select public.reorder_pipeline_stages(%L, array[%L, %L, %L, %L, %L]::uuid[])$$,
                        :'pipeline_a', :'stage_visit', :'stage_a_new', :'stage_contacted', :'stage_quote', :'stage_nego'),
  '42501', 'No tienes permiso para editar este embudo.', '3.9 un member no reordena');
with u as (update public.pipeline_stages set name = 'Hackeada' where id = :'stage_a_new' returning 1)
select is(count(*)::int, 0, '3.10 un member no renombra etapas') from u;
with d as (delete from public.pipeline_stages where id = :'stage_visit' returning 1)
select is(count(*)::int, 0, '3.11 un member no borra etapas') from d;

-- Reordenar.
select pg_temp.login_as(:'admin_a');
select lives_ok(format($$select public.reorder_pipeline_stages(%L, array[%L, %L, %L, %L, %L]::uuid[])$$,
                       :'pipeline_a', :'stage_visit', :'stage_a_new', :'stage_nego', :'stage_quote', :'stage_contacted'),
  '3.12 admin_a reordena las etapas abiertas');
select results_eq(format($$select name, position from public.pipeline_stages where pipeline_id = %L order by position$$, :'pipeline_a'),
  $$values ('Visita técnica'::text, 0), ('Nuevo', 1), ('Negociación', 2), ('Cotización enviada', 3), ('Contactado', 4),
           ('Ganado', 5), ('Perdido', 6)$$,
  '3.13 el orden nuevo se guarda; Ganado y Perdido siguen al final');
select throws_ok(format($$select public.reorder_pipeline_stages(%L, array[%L, %L, %L, %L]::uuid[])$$,
                        :'pipeline_a', :'stage_visit', :'stage_a_new', :'stage_nego', :'stage_quote'),
  '22023', 'La lista de etapas no coincide con el embudo. Recarga la página e inténtalo de nuevo.',
  '3.14 falta una etapa → se rechaza');
select throws_ok(format($$select public.reorder_pipeline_stages(%L, array[%L, %L, %L, %L, %L, %L]::uuid[])$$,
                        :'pipeline_a', :'stage_a_won', :'stage_visit', :'stage_a_new', :'stage_nego', :'stage_quote', :'stage_contacted'),
  '22023', 'La lista de etapas no coincide con el embudo. Recarga la página e inténtalo de nuevo.',
  '3.15 Ganado no se mueve entre las abiertas');
select throws_ok(format($$select public.reorder_pipeline_stages(%L, array[%L, %L, %L, %L, %L]::uuid[])$$,
                        :'pipeline_a', :'stage_visit', :'stage_visit', :'stage_nego', :'stage_quote', :'stage_contacted'),
  '22023', 'La lista de etapas no coincide con el embudo. Recarga la página e inténtalo de nuevo.',
  '3.16 una etapa repetida → se rechaza');
select is((select count(*)::int from public.audit_logs where table_name = 'pipeline_stages' and action = 'update'
           and record_id = :'stage_a_won'), 1,
  '3.17 reordenar solo registra las etapas que sí cambiaron de lugar');

-- Renombrar (UPDATE directo, protegido por la RLS).
update public.pipeline_stages set name = 'Primer contacto' where id = :'stage_contacted';
select results_eq(format($$select subject_label, changes from public.audit_logs where table_name = 'pipeline_stages'
                          and record_id = %L and action = 'update' and changes ? 'name'$$, :'stage_contacted'),
  $$values ('Primer contacto'::text, '{"name": ["Contactado", "Primer contacto"]}'::jsonb)$$,
  '3.18 renombrar una etapa queda en la bitácora');

-- Una etapa con oportunidades no se borra (también cuentan las de la papelera).
-- (Preparación como postgres; el borrado lo intenta admin_a.)
select pg_temp.logout();
insert into public.contacts (organization_id, first_name, created_by)
values (:'org_a', 'Cliente Etapa', :'admin_a') returning id as contact_x \gset
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
values (:'org_a', :'contact_x', :'pipeline_a', :'stage_visit', 'Lead activo') returning id as lead_x \gset
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
values (:'org_a', :'contact_x', :'pipeline_a', :'stage_visit', 'Lead a la papelera') returning id as lead_y \gset
update public.leads set deleted_at = now() where id = :'lead_y';
select pg_temp.login_as(:'admin_a');
select throws_ok(format($$delete from public.pipeline_stages where id = %L$$, :'stage_visit'),
  'P0001', 'Esta etapa tiene 2 oportunidades (1 en la papelera). Muévelas a otra etapa antes de eliminarla. Las que están en la papelera, restáuralas primero.',
  '3.19 una etapa con oportunidades no se borra, con un mensaje claro');
update public.leads set deleted_at = null where id = :'lead_y';
update public.leads set stage_id = :'stage_a_new' where id = :'lead_y';
select throws_ok(format($$delete from public.pipeline_stages where id = %L$$, :'stage_visit'),
  'P0001', 'Esta etapa tiene 1 oportunidad. Muévela a otra etapa antes de eliminarla.',
  '3.20 en singular cuando queda una');
update public.leads set stage_id = :'stage_a_new' where id = :'lead_x';
select lives_ok(format($$delete from public.pipeline_stages where id = %L$$, :'stage_visit'),
  '3.21 sin oportunidades, la etapa se borra');
select results_eq(format($$select action, subject_label from public.audit_logs where table_name = 'pipeline_stages'
                          and record_id = %L and action = 'delete'$$, :'stage_visit'),
  $$values ('delete'::text, 'Visita técnica'::text)$$, '3.22 borrar una etapa queda en la bitácora');
select throws_ok(format($$delete from public.pipeline_stages where id = %L$$, :'stage_a_won'),
  'P0001', 'No se puede eliminar la etapa de ventas ganadas ni la de perdidas.', '3.23 Ganado no se borra');
select throws_ok(format($$delete from public.pipeline_stages where id = %L$$, :'stage_a_lost'),
  'P0001', 'No se puede eliminar la etapa de ventas ganadas ni la de perdidas.', '3.24 Perdido no se borra');
select lives_ok(format($$select public.add_pipeline_stage(%L, 'Seguimiento')$$, :'pipeline_a'),
  '3.25 después de borrar, agregar otra etapa vuelve a numerar sin huecos');
select results_eq(format($$select position from public.pipeline_stages where pipeline_id = %L order by position$$, :'pipeline_a'),
  $$values (0), (1), (2), (3), (4), (5), (6)$$, '3.26 posiciones consecutivas');

-- ════════════════════════════════════════════════════════════════════════════
-- 4. Datos del negocio
-- ════════════════════════════════════════════════════════════════════════════

select lives_ok(format($$update public.organizations set name = 'Org A Renombrada', industry = 'Comercio o tienda',
                         city = 'Puebla', state = 'Puebla', business_phone = '+522221234567' where id = %L$$, :'org_a'),
  '4.1 admin_a edita nombre, sector, ciudad, estado y teléfono');
select results_eq(format($$select name, industry, city, state, business_phone from public.organizations where id = %L$$, :'org_a'),
  $$values ('Org A Renombrada'::text, 'Comercio o tienda'::text, 'Puebla'::text, 'Puebla'::text, '+522221234567'::text)$$,
  '4.2 los datos quedan guardados');
select throws_ok(format($$update public.organizations set business_phone = '2221234567' where id = %L$$, :'org_a'),
  '23514', null, '4.3 un teléfono que no está en E.164 se rechaza');
select pg_temp.logout();
select results_eq(format($$select actor_label, subject_label from public.audit_logs where organization_id = %L
                          and table_name = 'organizations' and action = 'update' order by id desc limit 1$$, :'org_a'),
  $$values ('Admin A (test.admin.a@example.com)'::text, 'Org A Renombrada'::text)$$,
  '4.4 el cambio de datos del negocio queda en la bitácora');
select pg_temp.login_as(:'outsider');
with u as (update public.organizations set name = 'Hackeada' where id = :'org_a' returning 1)
select is(count(*)::int, 0, '4.5 un member no edita los datos del negocio') from u;
select pg_temp.login_as(:'owner_b');
with u as (update public.organizations set name = 'Hackeada' where id = :'org_a' returning 1)
select is(count(*)::int, 0, '4.6 owner_b no edita la Org A') from u;

-- ════════════════════════════════════════════════════════════════════════════
-- 5. Reglas del equipo que la interfaz explica
-- ════════════════════════════════════════════════════════════════════════════

select pg_temp.login_as(:'owner_a');
select throws_ok(format($$delete from public.organization_members where organization_id = %L and user_id = %L$$,
                        :'org_a', :'owner_a'),
  'P0001', 'El negocio debe tener un propietario. Transfiere la propiedad antes de quitarlo o cambiar su rol.',
  '5.1 el propietario no puede salir sin transferir la propiedad');
select pg_temp.login_as(:'outsider');
select is((select count(*)::int from public.audit_logs), 0, '5.2 un member no ve la bitácora');

select * from finish();
rollback;
