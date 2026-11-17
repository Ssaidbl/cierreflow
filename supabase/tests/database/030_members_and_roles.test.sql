-- Quitar miembros, cambiar roles y transferir la propiedad
-- (docs/SECURITY.md §6, pruebas 22 a 25; decisión del usuario del 2026-11-17:
--  un Admin solo quita Members, solo el Owner quita Admins, exactamente un Owner).
begin;
\ir _fixtures.psql

select plan(41);

-- Para tener un segundo admin y un segundo member hace falta subir el límite del plan
-- dentro de esta transacción (se deshace al final).
update public.plans set max_members = 10 where code = 'free';
\set admin_a2  'faaaaaaa-0000-4000-8000-000000000004'
\set member_a2 'faaaaaaa-0000-4000-8000-000000000005'
insert into auth.users (id, aud, role, email, email_confirmed_at) values
  (:'admin_a2', 'authenticated', 'authenticated', 'admin.a2@example.com', now()),
  (:'member_a2', 'authenticated', 'authenticated', 'member.a2@example.com', now());
insert into public.organization_members (organization_id, user_id, role, invited_by) values
  (:'org_a', :'admin_a2', 'admin', :'owner_a'),
  (:'org_a', :'member_a2', 'member', :'owner_a');

create function pg_temp.is_member(p_org uuid, p_user uuid) returns boolean language sql as $$
  select exists (select 1 from public.organization_members where organization_id = p_org and user_id = p_user)
$$;
grant execute on function pg_temp.is_member(uuid, uuid) to authenticated;

-- ── Quitar miembros ──────────────────────────────────────────────────────────
-- Admin: no quita al owner ni a otro admin (0 filas afectadas)…
select pg_temp.login_as(:'admin_a');
delete from public.organization_members where organization_id = :'org_a' and user_id = :'owner_a';
delete from public.organization_members where organization_id = :'org_a' and user_id = :'admin_a2';
select pg_temp.logout();
select ok(pg_temp.is_member(:'org_a', :'owner_a'), 'admin_a no puede quitar al owner');
select ok(pg_temp.is_member(:'org_a', :'admin_a2'), 'admin_a no puede quitar a otro admin');

-- …pero sí a un member.
select pg_temp.login_as(:'admin_a');
delete from public.organization_members where organization_id = :'org_a' and user_id = :'member_a2';
select pg_temp.logout();
select ok(not pg_temp.is_member(:'org_a', :'member_a2'), 'admin_a sí quita a un member');

-- Member: no quita a nadie más.
select pg_temp.login_as(:'member_a');
delete from public.organization_members where organization_id = :'org_a' and user_id = :'admin_a';
delete from public.organization_members where organization_id = :'org_a' and user_id = :'owner_a';
select pg_temp.logout();
select ok(pg_temp.is_member(:'org_a', :'admin_a'), 'member_a no puede quitar a un admin');
select ok(pg_temp.is_member(:'org_a', :'owner_a'), 'member_a no puede quitar al owner');

-- Nadie de otra organización quita miembros de A.
select pg_temp.login_as(:'owner_b');
delete from public.organization_members where organization_id = :'org_a';
select pg_temp.logout();
select is((select count(*)::int from public.organization_members where organization_id = :'org_a'), 4,
  'owner_b no quita miembros de A');

-- Owner: quita a un admin.
select pg_temp.login_as(:'owner_a');
delete from public.organization_members where organization_id = :'org_a' and user_id = :'admin_a2';
select pg_temp.logout();
select ok(not pg_temp.is_member(:'org_a', :'admin_a2'), 'owner_a sí quita a un admin');

-- Owner: quita a un member (se vuelve a agregar para las siguientes pruebas).
insert into public.organization_members (organization_id, user_id, role) values (:'org_a', :'member_a2', 'member');
select pg_temp.login_as(:'owner_a');
delete from public.organization_members where organization_id = :'org_a' and user_id = :'member_a2';
select pg_temp.logout();
select ok(not pg_temp.is_member(:'org_a', :'member_a2'), 'owner_a sí quita a un member');

-- El owner no puede quitarse a sí mismo (salir) ni dejar el negocio sin owner.
select pg_temp.login_as(:'owner_a');
select throws_ok(format($$delete from public.organization_members where organization_id = %L and user_id = %L$$, :'org_a', :'owner_a'),
  'P0001', 'El negocio debe tener un propietario. Transfiere la propiedad antes de quitarlo o cambiar su rol.',
  'el owner no puede salir de su organización');

-- Admin y member sí pueden salir por su cuenta.
select pg_temp.logout();
insert into public.organization_members (organization_id, user_id, role) values (:'org_a', :'admin_a2', 'admin');
select pg_temp.login_as(:'admin_a2');
delete from public.organization_members where organization_id = :'org_a' and user_id = :'admin_a2';
select pg_temp.logout();
select ok(not pg_temp.is_member(:'org_a', :'admin_a2'), 'un admin puede salir');
insert into public.organization_members (organization_id, user_id, role) values (:'org_a', :'member_a2', 'member');
select pg_temp.login_as(:'member_a2');
delete from public.organization_members where organization_id = :'org_a' and user_id = :'member_a2';
select pg_temp.logout();
select ok(not pg_temp.is_member(:'org_a', :'member_a2'), 'un member puede salir');

-- ── change_member_role (23) ─────────────────────────────────────────────────
select pg_temp.login_as(:'admin_a');
select throws_ok(format($$select public.change_member_role(%L, %L, 'admin')$$, :'org_a', :'member_a'),
  '42501', 'Solo el propietario puede cambiar roles.', 'admin_a no cambia roles');
select pg_temp.login_as(:'member_a');
select throws_ok(format($$select public.change_member_role(%L, %L, 'admin')$$, :'org_a', :'member_a'),
  '42501', 'Solo el propietario puede cambiar roles.', 'member_a no cambia roles (ni el suyo)');
select pg_temp.login_as(:'owner_a');
select throws_ok(format($$select public.change_member_role(%L, %L, 'member')$$, :'org_b', :'owner_b'),
  '42501', 'Solo el propietario puede cambiar roles.', 'owner_a no cambia roles en la Org B');
select throws_ok(format($$select public.change_member_role(%L, %L, 'owner')$$, :'org_a', :'member_a'),
  '22023', 'El rol debe ser admin o member.', 'change_member_role no asigna owner');
select throws_ok(format($$select public.change_member_role(%L, %L, 'member')$$, :'org_a', :'owner_a'),
  'P0001', 'Para cambiar al propietario, transfiere la propiedad.', 'el owner no se degrada a sí mismo');
select throws_ok(format($$select public.change_member_role(%L, %L, 'admin')$$, :'org_a', :'outsider'),
  'P0001', 'Esa persona no es miembro del negocio.', 'no cambia el rol de quien no es miembro');
select lives_ok(format($$select public.change_member_role(%L, %L, 'admin')$$, :'org_a', :'member_a'),
  'owner_a convierte a member_a en admin');
select pg_temp.logout();
select is((select role from public.organization_members where organization_id = :'org_a' and user_id = :'member_a'),
  'admin', 'member_a ahora es admin');
select pg_temp.login_as(:'owner_a');
select lives_ok(format($$select public.change_member_role(%L, %L, 'member')$$, :'org_a', :'member_a'),
  'owner_a regresa a member_a a member');
select pg_temp.logout();
select is((select role from public.organization_members where organization_id = :'org_a' and user_id = :'member_a'),
  'member', 'member_a vuelve a ser member');

-- ── Exactamente un owner (24) ───────────────────────────────────────────────
select throws_ok(format($$update public.organization_members set role = 'owner' where organization_id = %L and user_id = %L$$,
  :'org_a', :'admin_a'), '23P01', null, 'no puede haber dos owners (restricción de exclusión)');
select throws_ok(format($$update public.organization_members set role = 'admin' where organization_id = %L and user_id = %L$$,
  :'org_a', :'owner_a'), 'P0001', null, 'no se puede degradar al owner sin transferir');
select throws_ok(format($$delete from auth.users where id = %L$$, :'owner_b'),
  'P0001', null, 'no se puede borrar la cuenta del owner de un negocio');
insert into public.organization_members (organization_id, user_id, role) values (:'org_a', :'member_a2', 'member');
select lives_ok(format($$delete from auth.users where id = %L$$, :'member_a2'),
  'borrar la cuenta de un member sí funciona (y lo quita del negocio)');

-- ── transfer_ownership (24) ─────────────────────────────────────────────────
select pg_temp.login_as(:'admin_a');
select throws_ok(format($$select public.transfer_ownership(%L, %L)$$, :'org_a', :'admin_a'),
  '42501', 'Solo el propietario puede transferir la propiedad.', 'admin_a no se transfiere la propiedad');
select pg_temp.login_as(:'owner_b');
select throws_ok(format($$select public.transfer_ownership(%L, %L)$$, :'org_a', :'owner_b'),
  '42501', 'Solo el propietario puede transferir la propiedad.', 'owner_b no transfiere la Org A');
select pg_temp.login_as(:'owner_a');
select throws_ok(format($$select public.transfer_ownership(%L, %L)$$, :'org_a', :'outsider'),
  'P0001', 'Esa persona no es miembro del negocio.', 'no se transfiere a quien no es miembro');
select throws_ok(format($$select public.transfer_ownership(%L, %L)$$, :'org_a', :'owner_a'),
  'P0001', 'Ya eres el propietario.', 'no se transfiere a sí mismo');
select lives_ok(format($$select public.transfer_ownership(%L, %L)$$, :'org_a', :'admin_a'),
  'owner_a transfiere la propiedad a admin_a');
select pg_temp.logout();
select is((select role from public.organization_members where organization_id = :'org_a' and user_id = :'admin_a'),
  'owner', 'admin_a es el nuevo owner');
select is((select role from public.organization_members where organization_id = :'org_a' and user_id = :'owner_a'),
  'admin', 'el owner anterior queda como admin');
select is((select count(*)::int from public.organization_members where organization_id = :'org_a' and role = 'owner'),
  1, 'sigue habiendo exactamente un owner');
select ok(exists (select 1 from public.audit_logs where organization_id = :'org_a' and action = 'ownership_transfer'),
  'la transferencia queda en la bitácora');

-- Con los roles nuevos, la regla de quitar miembros se aplica al nuevo owner y al nuevo admin.
select pg_temp.login_as(:'owner_a');
select throws_ok(format($$select public.change_member_role(%L, %L, 'admin')$$, :'org_a', :'member_a'),
  '42501', 'Solo el propietario puede cambiar roles.', 'el owner anterior ya no cambia roles');
delete from public.organization_members where organization_id = :'org_a' and user_id = :'admin_a';
select pg_temp.logout();
select ok(pg_temp.is_member(:'org_a', :'admin_a'), 'el owner anterior (ahora admin) no quita al nuevo owner');

-- ── Borrado en cascada de una organización (solo con la llave secreta / postgres) ─────
select lives_ok(format($$delete from public.organizations where id = %L$$, :'org_b'),
  'borrar una organización en cascada no choca con los triggers');
select is((select count(*)::int from public.organization_members where organization_id = :'org_b'), 0, 'cascada: miembros');
select is((select count(*)::int from public.pipelines where organization_id = :'org_b'), 0, 'cascada: embudos');
select is((select count(*)::int from public.pipeline_stages where organization_id = :'org_b'), 0, 'cascada: etapas');
select is((select count(*)::int from public.audit_logs where organization_id = :'org_b'), 0, 'cascada: bitácora');

select * from finish();
rollback;
