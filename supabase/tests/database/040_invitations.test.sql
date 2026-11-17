-- Invitaciones: quién invita a qué rol, aceptación, consulta anónima y límite de miembros
-- (docs/SECURITY.md §6, pruebas 21, 27, 28 y 36).
begin;
\ir _fixtures.psql

select plan(42);

create function pg_temp.token_hash(p_token text) returns text language sql as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;

-- La Org A tiene 3 de 3 miembros. Para probar roles se sube el límite a 10.
update public.plans set max_members = 10 where code = 'free';

\set nuevo1   'dddddddd-0000-4000-8000-000000000001'
\set nuevo2   'dddddddd-0000-4000-8000-000000000002'
\set sin_conf 'dddddddd-0000-4000-8000-000000000003'
insert into auth.users (id, aud, role, email, email_confirmed_at) values
  (:'nuevo1', 'authenticated', 'authenticated', 'nuevo1@example.com', now()),
  (:'nuevo2', 'authenticated', 'authenticated', 'Nuevo2@Example.com', now()),
  (:'sin_conf', 'authenticated', 'authenticated', 'sinconfirmar@example.com', null);

-- ── 21. Quién invita y a qué rol ────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select throws_ok(format($$select public.create_invitation(%L, 'x@example.com', 'member')$$, :'org_a'),
  '42501', 'No tienes permiso para invitar miembros a este negocio.', 'member_a no puede invitar');
select pg_temp.login_as(:'outsider');
select throws_ok(format($$select public.create_invitation(%L, 'x@example.com', 'member')$$, :'org_a'),
  '42501', 'No tienes permiso para invitar miembros a este negocio.', 'outsider no puede invitar');

select pg_temp.login_as(:'admin_a');
select throws_ok(format($$select public.create_invitation(%L, 'x@example.com', 'admin')$$, :'org_a'),
  '42501', 'Solo el propietario puede invitar administradores.', 'admin_a no invita como admin');
select throws_ok(format($$insert into public.organization_invitations (organization_id, email, role, token_hash)
                          values (%L, 'x@example.com', 'admin', 'h')$$, :'org_a'),
  '42501', null, 'admin_a tampoco crea una invitación de admin con insert directo');
select throws_ok(format($$select public.create_invitation(%L, 'x@example.com', 'owner')$$, :'org_a'),
  '22023', 'El rol de la invitación debe ser admin o member.', 'nadie invita como owner');
select throws_ok(format($$select public.create_invitation(%L, 'no-es-correo', 'member')$$, :'org_a'),
  '22023', 'El correo no es válido.', 'correo inválido rechazado');
select throws_ok(format($$select public.create_invitation(%L, 'TEST.MEMBER.A@example.com', 'member')$$, :'org_a'),
  'P0001', 'Esa persona ya es miembro del negocio.', 'no se invita a quien ya es miembro');

select public.create_invitation(:'org_a', 'nuevo1@example.com', 'member') as token1 \gset
select is(length(:'token1'), 64, 'admin_a invita como member y recibe un token de 64 caracteres');
select throws_ok(format($$select public.create_invitation(%L, ' NUEVO1@example.com ', 'member')$$, :'org_a'),
  'P0001', 'Ya hay una invitación vigente para ese correo.', 'no se duplica una invitación vigente');

select pg_temp.login_as(:'owner_a');
select public.create_invitation(:'org_a', 'nuevo2@example.com', 'admin') as token2 \gset
select isnt(:'token2'::text, :'token1'::text, 'owner_a invita como admin');
select public.create_invitation(:'org_a', 'sinconfirmar@example.com', 'member') as token_sin_conf \gset

select pg_temp.logout();
select is((select token_hash from public.organization_invitations where email = 'nuevo1@example.com'),
  pg_temp.token_hash(:'token1'), 'solo se guarda el hash del token');
select is((select invited_by from public.organization_invitations where email = 'nuevo1@example.com'),
  :'admin_a'::uuid, 'invited_by es quien invitó');
select ok((select expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour'
           from public.organization_invitations where email = 'nuevo1@example.com'), 'vence en 7 días');

-- ── 28. get_invitation ──────────────────────────────────────────────────────
select pg_temp.login_anon();
select results_eq(format($$select organization_name, role from public.get_invitation(%L)$$, :'token1'),
  $$values ('Org A'::text, 'member'::text)$$, 'anon ve negocio y rol con un token válido');
select is((select count(*)::int from public.get_invitation('token-que-no-existe')), 0,
  'anon no obtiene nada con un token inválido');
select is((select count(*)::int from public.get_invitation('')), 0, 'token vacío: nada');
select is((select proargnames::text[] from pg_proc where oid = 'public.get_invitation(text)'::regprocedure),
  array['p_token', 'organization_name', 'role', 'expires_at'],
  'get_invitation solo devuelve nombre del negocio, rol y vigencia (sin correo ni ids)');

-- ── 27. accept_invitation ───────────────────────────────────────────────────
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token1'), '42501', null, 'anon no puede aceptar');

select pg_temp.login_as(:'nuevo1');
select throws_ok($$select public.accept_invitation('token-que-no-existe')$$,
  'P0001', 'La invitación no es válida.', 'token inválido');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token2'),
  'P0001', 'Esta invitación es para otro correo.', 'correo distinto al invitado');
select pg_temp.login_as(:'sin_conf');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_sin_conf'),
  'P0001', 'Confirma tu correo antes de aceptar la invitación.', 'correo sin confirmar');

-- Invitación vencida (insertada a mano con fecha pasada).
select pg_temp.logout();
insert into public.organization_invitations (organization_id, email, role, token_hash, invited_by, expires_at, created_at)
values (:'org_a', 'vencida@example.com', 'member', pg_temp.token_hash('token-vencido'), :'owner_a',
        now() - interval '1 day', now() - interval '8 days');
update auth.users set email = 'vencida@example.com' where id = :'sin_conf';
update auth.users set email_confirmed_at = now() where id = :'sin_conf';
select pg_temp.login_as(:'sin_conf');
select throws_ok($$select public.accept_invitation('token-vencido')$$,
  'P0001', 'Esta invitación venció. Pide una nueva.', 'invitación vencida');
select is((select count(*)::int from public.get_invitation('token-vencido')), 0, 'get_invitation no muestra vencidas');

-- Revocada: admin_a la cancela; no se puede deshacer.
select pg_temp.login_as(:'admin_a');
update public.organization_invitations set revoked_at = now() where email = 'sinconfirmar@example.com';
select throws_ok($$update public.organization_invitations set revoked_at = null where email = 'sinconfirmar@example.com'$$,
  'P0001', 'No se puede modificar una invitación aceptada o cancelada.', 'una revocación no se deshace');
select throws_ok($$update public.organization_invitations set expires_at = now() + interval '1 year' where email = 'nuevo1@example.com'$$,
  '42501', null, 'la vigencia no se puede alargar');
select pg_temp.logout();
update auth.users set email = 'sinconfirmar@example.com' where id = :'sin_conf';
select pg_temp.login_as(:'sin_conf');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_sin_conf'),
  'P0001', 'Esta invitación fue cancelada.', 'invitación revocada');
select is((select count(*)::int from public.get_invitation(:'token_sin_conf')), 0, 'get_invitation no muestra revocadas');

-- Válida: nuevo1 acepta y queda como member.
select pg_temp.login_as(:'nuevo1');
select is(public.accept_invitation(:'token1'), :'org_a'::uuid, 'accept_invitation devuelve la organización');
select is((select role from public.organization_members where organization_id = :'org_a' and user_id = :'nuevo1'),
  'member', 'nuevo1 es member de la Org A');
select ok((select count(*) = 1 from public.organizations), 'nuevo1 ya ve su organización');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token1'),
  'P0001', 'Esta invitación ya fue usada.', 'una invitación no se usa dos veces');
select is((select count(*)::int from public.get_invitation(:'token1')), 0, 'get_invitation no muestra aceptadas');

-- El correo se compara sin importar mayúsculas: nuevo2 (Nuevo2@Example.com) acepta como admin.
select pg_temp.login_as(:'nuevo2');
select lives_ok(format($$select public.accept_invitation(%L)$$, :'token2'), 'nuevo2 acepta (mayúsculas distintas)');
select pg_temp.logout();
select is((select role from public.organization_members where organization_id = :'org_a' and user_id = :'nuevo2'),
  'admin', 'nuevo2 es admin de la Org A');
select is((select accepted_by from public.organization_invitations where email = 'nuevo2@example.com'),
  :'nuevo2'::uuid, 'la invitación registra quién aceptó');
select ok(exists (select 1 from public.audit_logs where organization_id = :'org_a' and action = 'invitation_accept'
                  and not (changes ? 'token_hash')),
  'la aceptación queda en la bitácora, sin el hash del token');

-- Borrar la cuenta de quien aceptó una invitación no choca con la protección de invitaciones.
select lives_ok(format($$delete from auth.users where id = %L$$, :'nuevo2'), 'se puede borrar la cuenta de quien aceptó una invitación');
select is((select accepted_by from public.organization_invitations where email = 'nuevo2@example.com'), null::uuid,
  'la invitación aceptada queda sin accepted_by');

-- Ya es miembro.
select pg_temp.login_as(:'owner_a');
select public.create_invitation(:'org_a', 'otro.correo@example.com', 'member') as token_dup \gset
select pg_temp.logout();
update auth.users set email = 'otro.correo@example.com' where id = :'nuevo1';
select pg_temp.login_as(:'nuevo1');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_dup'),
  'P0001', 'Ya perteneces a este negocio.', 'no se acepta si ya es miembro');

-- ── 36. Límite de miembros del plan ─────────────────────────────────────────
-- Org A: owner_a, admin_a, member_a, nuevo1 = 4 miembros + 1 invitación vigente (token_dup).
select pg_temp.logout();
update public.plans set max_members = 5 where code = 'free';
select pg_temp.login_as(:'owner_a');
select throws_ok(format($$select public.create_invitation(%L, 'sin.lugar@example.com', 'member')$$, :'org_a'),
  'P0001', 'Tu plan permite hasta 5 miembros, contando las invitaciones pendientes.',
  'create_invitation cuenta miembros + invitaciones vigentes');
-- Si se cancela la invitación pendiente, se libera el lugar.
update public.organization_invitations set revoked_at = now() where email = 'otro.correo@example.com';
select public.create_invitation(:'org_a', 'con.lugar@example.com', 'member') as token_lugar \gset
select is(length(:'token_lugar'), 64, 'al cancelar una invitación se libera su lugar');

-- accept_invitation vuelve a validar el límite (p. ej. si el plan bajó).
select pg_temp.logout();
update public.plans set max_members = 4 where code = 'free';
insert into auth.users (id, aud, role, email, email_confirmed_at)
values ('dddddddd-0000-4000-8000-000000000009', 'authenticated', 'authenticated', 'con.lugar@example.com', now());
select pg_temp.login_as('dddddddd-0000-4000-8000-000000000009');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_lugar'),
  'P0001', 'Tu plan permite hasta 4 miembros.', 'accept_invitation vuelve a validar el límite');

select * from finish();
rollback;
