-- Cuando quien creó una invitación sale o es removido del negocio, sus invitaciones pendientes
-- se revocan solas (decisión del usuario, 2026-11-17). Solo las de ESE negocio y solo las pendientes.
begin;
\ir _fixtures.psql

select plan(24);

-- Espacio para invitar (la Org A ya tiene 3 de 3 miembros en el plan free).
update public.plans set max_members = 10 where code = 'free';

\set amigo1 'abababab-0000-4000-8000-000000000001'
\set amigo2 'abababab-0000-4000-8000-000000000002'
insert into auth.users (id, aud, role, email, email_confirmed_at) values
  (:'amigo1', 'authenticated', 'authenticated', 'amigo1@example.com', now()),
  (:'amigo2', 'authenticated', 'authenticated', 'amigo2@example.com', now());

-- admin_a también es admin de la Org B, para comprobar que no se tocan las invitaciones de otro negocio.
insert into public.organization_members (organization_id, user_id, role, invited_by)
values (:'org_b', :'admin_a', 'admin', :'owner_b');

select has_trigger('public', 'organization_members', 'revoke_invitations_of_departed_member',
  'organization_members revoca las invitaciones de quien sale');
select is((select prosecdef from pg_proc where oid = 'private.revoke_invitations_of_departed_member()'::regprocedure),
  true, 'la función del trigger es security definer (justificada en SECURITY.md)');
select ok(not has_function_privilege('authenticated', 'private.revoke_invitations_of_departed_member()', 'execute'),
  'authenticated no puede ejecutar la función directamente');

-- ── 1. El admin sale por su cuenta ──────────────────────────────────────────
select pg_temp.login_as(:'admin_a');
select public.create_invitation(:'org_a', 'amigo1@example.com', 'member') as token_amigo1 \gset
select public.create_invitation(:'org_a', 'pendiente.a@example.com', 'member') as token_pend_a \gset
select public.create_invitation(:'org_b', 'pendiente.b@example.com', 'member') as token_pend_b \gset
-- Una de sus invitaciones ya fue aceptada antes de que saliera.
select pg_temp.login_as(:'amigo1');
select public.accept_invitation(:'token_amigo1');
-- El owner también tiene una invitación pendiente.
select pg_temp.login_as(:'owner_a');
select public.create_invitation(:'org_a', 'del.owner@example.com', 'member') as token_owner \gset

select pg_temp.login_as(:'admin_a');
select lives_ok(format($$delete from public.organization_members where organization_id = %L and user_id = %L$$,
                       :'org_a', :'admin_a'),
  'admin_a sale de la Org A');

select pg_temp.logout();
select ok((select revoked_at is not null from public.organization_invitations where email = 'pendiente.a@example.com'),
  '1a. su invitación pendiente en A quedó revocada');
select ok((select accepted_at is not null and revoked_at is null from public.organization_invitations where email = 'amigo1@example.com'),
  '1b. su invitación ya aceptada no cambia');
select ok((select revoked_at is null from public.organization_invitations where email = 'pendiente.b@example.com'),
  '1c. su invitación en la Org B (donde sigue) no cambia');
select ok((select revoked_at is null from public.organization_invitations where email = 'del.owner@example.com'),
  '1d. la invitación del owner no cambia');
select is((select count(*)::int from public.organization_members where organization_id = :'org_a' and user_id = :'amigo1'), 1,
  '1e. quien ya había aceptado sigue siendo miembro');
select is((select actor_id from public.audit_logs
           where table_name = 'organization_invitations' and action = 'invitation_revoke'
             and record_id = (select id::text from public.organization_invitations where email = 'pendiente.a@example.com')),
  :'admin_a'::uuid, '1f. la bitácora registra la revocación con quien salió como actor');

select pg_temp.login_as(:'outsider');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_pend_a'),
  'P0001', 'Esta invitación fue cancelada.', '1g. la invitación revocada ya no se acepta');
select pg_temp.login_anon();
select is((select count(*)::int from public.get_invitation(:'token_pend_a')), 0,
  '1h. get_invitation ya no la muestra');
select is((select count(*)::int from public.get_invitation(:'token_pend_b')), 1,
  '1i. get_invitation sigue mostrando la de la Org B');

-- ── 2. El owner remueve a un admin ──────────────────────────────────────────
select pg_temp.logout();
insert into public.organization_members (organization_id, user_id, role, invited_by)
values (:'org_a', :'admin_a', 'admin', :'owner_a');
select pg_temp.login_as(:'admin_a');
select public.create_invitation(:'org_a', 'amigo2@example.com', 'member') as token_amigo2 \gset
-- Cambiar de rol no es salir: la invitación sigue vigente.
select pg_temp.login_as(:'owner_a');
select public.change_member_role(:'org_a', :'admin_a', 'member');
select ok((select revoked_at is null from public.organization_invitations where email = 'amigo2@example.com'),
  '2-. degradar a member no revoca sus invitaciones (solo salir o ser removido)');
select lives_ok(format($$delete from public.organization_members where organization_id = %L and user_id = %L$$,
                       :'org_a', :'admin_a'),
  'owner_a remueve a admin_a');
select pg_temp.logout();
select ok((select revoked_at is not null from public.organization_invitations where email = 'amigo2@example.com'),
  '2a. la invitación pendiente del admin removido quedó revocada');
select is((select actor_id from public.audit_logs
           where table_name = 'organization_invitations' and action = 'invitation_revoke'
             and record_id = (select id::text from public.organization_invitations where email = 'amigo2@example.com')),
  :'owner_a'::uuid, '2b. la bitácora registra al owner como actor');
select pg_temp.login_as(:'amigo2');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_amigo2'),
  'P0001', 'Esta invitación fue cancelada.', '2c. el invitado ya no puede entrar');

-- ── 3. Salir sin invitaciones pendientes no falla ───────────────────────────
select pg_temp.login_as(:'member_a');
select lives_ok(format($$delete from public.organization_members where organization_id = %L and user_id = %L$$,
                       :'org_a', :'member_a'),
  '3. member_a sale sin invitaciones pendientes');

-- ── 4. Se borra la cuenta de quien invitó ───────────────────────────────────
-- admin_a sigue en la Org B con una invitación pendiente. Al borrar la cuenta, la membresía se borra
-- en cascada y la invitación debe quedar revocada (no solo con invited_by = null).
select pg_temp.logout();
select lives_ok(format($$delete from auth.users where id = %L$$, :'admin_a'), '4. se borra la cuenta de admin_a');
select ok((select revoked_at is not null and invited_by is null
           from public.organization_invitations where email = 'pendiente.b@example.com'),
  '4a. su invitación pendiente en la Org B quedó revocada');
select pg_temp.login_as(:'outsider');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_pend_b'),
  'P0001', 'Esta invitación fue cancelada.', '4b. y ya no se puede aceptar');

-- ── 5. Borrar una organización completa sigue funcionando ───────────────────
select pg_temp.logout();
select lives_ok(format($$delete from public.organizations where id = %L$$, :'org_a'),
  '5. el borrado en cascada de la organización no falla');
select is((select count(*)::int from public.organization_invitations where organization_id = :'org_a'), 0,
  '5a. sus invitaciones se borraron en cascada');

select * from finish();
rollback;
