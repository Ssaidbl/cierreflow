-- Revisión de seguridad (2026-11-17): intentos de ataque que no cubren las pruebas 010–070.
-- Cada prueba afirma el comportamiento SEGURO; si falla, demuestra una vulnerabilidad.
--   A. Usuario de la Org B intenta leer o modificar la Org A por caminos indirectos.
--   B. Escalada de rol dentro de la Org A.
--   C. Aceptar una invitación ajena.
--   D. Leer el token (o su hash) de una invitación.
begin;
\ir _fixtures.psql

select no_plan();

create function pg_temp.token_hash(p_token text) returns text language sql as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;
grant execute on function pg_temp.token_hash(text) to anon, authenticated;

-- Espacio para invitar (la Org A ya tiene 3 de 3 miembros en el plan free).
update public.plans set max_members = 10 where code = 'free';

\set victima  'eeeeeeee-0000-4000-8000-000000000001'
\set atacante 'eeeeeeee-0000-4000-8000-000000000002'
insert into auth.users (id, aud, role, email, email_confirmed_at) values
  (:'victima', 'authenticated', 'authenticated', 'victima@example.com', now()),
  -- Mismo correo que la víctima pero sin confirmar (alguien se registró con un correo ajeno).
  (:'atacante', 'authenticated', 'authenticated', 'Victima@Example.com ', null);

-- Invitaciones vigentes de la Org A creadas por su owner (token en claro solo en esta prueba).
select pg_temp.login_as(:'owner_a');
select public.create_invitation(:'org_a', 'victima@example.com', 'admin') as token_victima \gset
select public.create_invitation(:'org_a', 'test.owner.b@example.com', 'member') as token_owner_b \gset
select pg_temp.logout();

insert into public.tasks (organization_id, title, created_by) values (:'org_a', 'Tarea secreta A', :'owner_a');
select id as task_a from public.tasks where organization_id = :'org_a' and title = 'Tarea secreta A' \gset
insert into public.tasks (organization_id, title, created_by) values (:'org_b', 'Tarea B', :'owner_b');
select id as task_b from public.tasks where organization_id = :'org_b' and title = 'Tarea B' \gset

-- ── A. La Org B contra la Org A ─────────────────────────────────────────────
select pg_temp.login_as(:'owner_b');

-- Mover una fila propia hacia A (las columnas de organización no tienen privilegio de UPDATE).
select throws_ok(format($$update public.tasks set organization_id = %L where id = %L$$, :'org_a', :'task_b'),
  '42501', null, 'A1. owner_b no mueve su tarea a la Org A');
-- Crear en B una etapa que apunte al embudo de A: la FK compuesta lo impide.
select throws_ok(format($$insert into public.pipeline_stages (organization_id, pipeline_id, name, position)
                          values (%L, %L, 'Etapa intrusa', 9)$$, :'org_b', :'pipeline_a'),
  '23503', null, 'A2. owner_b no cuelga una etapa de B en el embudo de A');
select throws_ok(format($$insert into public.pipeline_stages (organization_id, pipeline_id, name, position)
                          values (%L, %L, 'Etapa intrusa', 9)$$, :'org_a', :'pipeline_a'),
  '42501', null, 'A3. owner_b no crea etapas en la Org A');
-- Hallazgo 1 (corregido en 20261117180000_security_fixes.sql): antes, enforce_plan_limits corría antes que la RLS
-- y respondía "Tu plan permite hasta 1 embudo." para una organización ajena real.
select throws_ok(format($$insert into public.pipelines (organization_id, name) values (%L, 'Intruso')$$, :'org_a'),
  '42501', null, 'A4. owner_b no crea embudos en la Org A (y el error no revela nada de A)');
-- Oráculo: el trigger security definer enforce_plan_limits corre ANTES que la RLS (WITH CHECK).
-- Si la respuesta para una organización real difiere de la de un id inventado, se filtra información.
select pg_temp.login_as(:'outsider');
select throws_ok(format($$insert into public.pipelines (organization_id, name) values (%L, 'Sonda')$$, :'org_a'),
  '42501', null, 'A4b. outsider (sin negocio) sondea la Org A: debe recibir solo 42501');
select throws_ok(format($$insert into public.pipelines (organization_id, name) values (%L, 'Sonda')$$, gen_random_uuid()),
  '42501', null, 'A4c. outsider con un id inventado recibe 42501 (referencia)');
-- A4 extendida a contacts (sesión 4): la Org A se deja justo en su límite de contactos, así que un trigger
-- que leyera el plan antes de verificar la membresía respondería "Tu plan permite hasta N contactos.".
select pg_temp.logout();
insert into public.contacts (organization_id, first_name, created_by) values (:'org_a', 'Contacto de A', :'owner_a');
update public.plans set max_contacts = 1 where code = 'free';
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, 'Control')$$, :'org_a'),
  'P0001', 'Tu plan permite hasta 1 contacto.', 'A4d. control: la Org A está en su límite (un miembro sí recibe el aviso del plan)');
select pg_temp.login_as(:'owner_b');
select throws_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, 'Intruso')$$, :'org_a'),
  '42501', 'new row violates row-level security policy for table "contacts"',
  'A4e. owner_b no crea contactos en la Org A llena y el error no revela su plan');
select pg_temp.login_as(:'outsider');
select throws_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, 'Sonda')$$, :'org_a'),
  '42501', 'new row violates row-level security policy for table "contacts"',
  'A4f. outsider sondea la Org A llena: solo recibe 42501');
select throws_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, 'Sonda')$$, gen_random_uuid()),
  '42501', 'new row violates row-level security policy for table "contacts"',
  'A4g. outsider con un id inventado recibe exactamente el mismo error (referencia)');
select pg_temp.logout();
update public.plans set max_contacts = 500 where code = 'free';

-- A4 extendida a leads (sesión 5): la Org A se deja justo en su límite de oportunidades activas. El trigger
-- enforce_plan_limits debe verificar is_org_member ANTES de leer el plan; si no, revelaría el límite de A.
select id as contact_a4 from public.contacts where organization_id = :'org_a' and first_name = 'Contacto de A' \gset
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, created_by)
values (:'org_a', :'contact_a4', :'pipeline_a', :'stage_a_new', 'Oportunidad de A', :'owner_a');
update public.plans set max_active_leads = 1 where code = 'free';
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, 'Control')$$, :'org_a', :'contact_a4', :'pipeline_a', :'stage_a_new'),
  'P0001', 'Tu plan permite hasta 1 oportunidad activa. Cierra (como ganada o perdida) o elimina alguna para agregar otra.',
  'A4h. control: la Org A está en su límite (un miembro sí recibe el aviso del plan)');
select pg_temp.login_as(:'owner_b');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, 'Intrusa')$$, :'org_a', :'contact_a4', :'pipeline_a', :'stage_a_new'),
  '42501', 'new row violates row-level security policy for table "leads"',
  'A4i. owner_b no crea oportunidades en la Org A llena y el error no revela su plan');
select pg_temp.login_as(:'outsider');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, 'Sonda')$$, :'org_a', :'contact_a4', :'pipeline_a', :'stage_a_new'),
  '42501', 'new row violates row-level security policy for table "leads"',
  'A4j. outsider sondea la Org A llena: solo recibe 42501');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, 'Sonda')$$, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()),
  '42501', 'new row violates row-level security policy for table "leads"',
  'A4k. outsider con ids inventados recibe exactamente el mismo error (referencia)');
-- Un contacto de A con oportunidades: el trigger que impide borrarlo tampoco debe responder a alguien de B.
select pg_temp.login_as(:'owner_b');
update public.contacts set deleted_at = now() where id = :'contact_a4';
select pg_temp.logout();
select is((select deleted_at from public.contacts where id = :'contact_a4'), null::timestamptz,
  'A4l. owner_b no borra contactos de A (la RLS filtra la fila antes del trigger)');
update public.plans set max_active_leads = 200 where code = 'free';
select pg_temp.login_as(:'owner_b');
-- RPC con el id de otra organización.
select throws_ok(format($$select public.create_invitation(%L, 'complice@example.com', 'member')$$, :'org_a'),
  '42501', null, 'A5. owner_b no invita a la Org A con la RPC');
select throws_ok(format($$insert into public.organization_invitations (organization_id, email, role, token_hash)
                          values (%L, 'complice@example.com', 'member', %L)$$, :'org_a', pg_temp.token_hash('mio')),
  '42501', null, 'A6. owner_b no inserta una invitación de la Org A directamente');
select throws_ok(format($$select public.change_member_role(%L, %L, 'member')$$, :'org_a', :'admin_a'),
  '42501', null, 'A7. owner_b no cambia roles en la Org A');
select throws_ok(format($$select public.transfer_ownership(%L, %L)$$, :'org_a', :'owner_b'),
  '42501', null, 'A8. owner_b no se transfiere la propiedad de la Org A');
-- Escrituras silenciosas (la RLS filtra la fila): se comprueba después que nada cambió.
update public.organization_invitations set revoked_at = now() where organization_id = :'org_a';
delete from public.organization_invitations where organization_id = :'org_a';
update public.tasks set title = 'Hackeada por B' where id = :'task_a';
delete from public.tasks where id = :'task_a';
delete from public.organization_members where organization_id = :'org_a';
-- Lectura por embebido/JOIN: la RLS de cada tabla aplica igual.
select is((select count(*)::int from public.organization_members m join public.profiles p on p.id = m.user_id
           where m.organization_id = :'org_a'), 0, 'A9. owner_b no ve miembros de A ni por JOIN');
select is((select count(*)::int from public.profiles where email like 'test.%.a@example.com'), 0,
  'A10. owner_b no ve los correos de los miembros de A');
select is((select count(*)::int from public.audit_logs where organization_id = :'org_a'), 0,
  'A11. owner_b no ve la bitácora de A');

select pg_temp.logout();
select is((select count(*)::int from public.organization_invitations
           where organization_id = :'org_a' and revoked_at is null), 2, 'A12. las invitaciones de A siguen vigentes');
select is((select title from public.tasks where id = :'task_a'), 'Tarea secreta A', 'A13. la tarea de A no cambió');
select is((select count(*)::int from public.organization_members where organization_id = :'org_a'), 3,
  'A14. los miembros de A siguen ahí');

-- ── B. Escalada de rol dentro de la Org A ───────────────────────────────────
select pg_temp.login_as(:'member_a');
select throws_ok(format($$update public.organization_members set role = 'admin' where organization_id = %L and user_id = %L$$,
                        :'org_a', :'member_a'),
  '42501', null, 'B1. member_a no se sube el rol con UPDATE directo');
select throws_ok(format($$select public.change_member_role(%L, %L, 'admin')$$, :'org_a', :'member_a'),
  '42501', null, 'B2. member_a no se sube el rol con la RPC');
select throws_ok(format($$select public.transfer_ownership(%L, %L)$$, :'org_a', :'member_a'),
  '42501', null, 'B3. member_a no se transfiere la propiedad');
select throws_ok(format($$select public.create_invitation(%L, 'alterno.member@example.com', 'admin')$$, :'org_a'),
  '42501', null, 'B4. member_a no se invita como admin con otro correo');

select pg_temp.login_as(:'admin_a');
select throws_ok(format($$select public.change_member_role(%L, %L, 'admin')$$, :'org_a', :'member_a'),
  '42501', null, 'B5. admin_a no cambia roles');
select throws_ok(format($$select public.transfer_ownership(%L, %L)$$, :'org_a', :'admin_a'),
  '42501', null, 'B6. admin_a no se queda con la propiedad');
-- El admin intenta sacar al owner (la política lo filtra; aunque pasara, ensure_owner_remains lo frena).
delete from public.organization_members where organization_id = :'org_a' and user_id = :'owner_a';
-- Un admin no debe poder revocar la invitación de admin que hizo el owner… pero no es escalada; se registra abajo.
select throws_ok(format($$insert into public.organization_invitations (organization_id, email, role, token_hash)
                          values (%L, 'alterno.admin@example.com', 'admin', %L)$$, :'org_a', pg_temp.token_hash('x')),
  '42501', null, 'B7. admin_a no crea invitaciones de admin con INSERT directo');

-- El member sale y trata de volver con la invitación de admin de otra persona.
select pg_temp.login_as(:'member_a');
delete from public.organization_members where organization_id = :'org_a' and user_id = :'member_a';
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_victima'),
  'P0001', 'Esta invitación es para otro correo.', 'B8. un ex-member no reingresa como admin con un token ajeno');

-- Claims manipulados en el JWT (user_metadata / app_metadata) no dan permisos.
select set_config('request.jwt.claims', json_build_object(
  'sub', :'outsider', 'role', 'authenticated',
  'user_metadata', json_build_object('role', 'owner', 'organization_id', :'org_a'),
  'app_metadata', json_build_object('role', 'owner', 'organization_id', :'org_a'))::text, true);
select set_config('role', 'authenticated', true);
select is((select count(*)::int from public.organizations where id = :'org_a'), 0,
  'B9. metadatos del JWT no dan acceso a la Org A');

select pg_temp.logout();
select is((select role from public.organization_members where organization_id = :'org_a' and user_id = :'owner_a'),
  'owner', 'B10. owner_a sigue siendo owner');
select is((select role from public.organization_members where organization_id = :'org_a' and user_id = :'admin_a'),
  'admin', 'B11. admin_a sigue siendo admin');

-- ── C. Aceptar una invitación ajena ─────────────────────────────────────────
-- owner_b tiene el enlace de la víctima (p. ej. se lo reenviaron por error).
select pg_temp.login_as(:'owner_b');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_victima'),
  'P0001', 'Esta invitación es para otro correo.', 'C1. owner_b no acepta la invitación de la víctima');
-- El hash (si se filtrara) no sirve como token.
select throws_ok(format($$select public.accept_invitation(%L)$$, pg_temp.token_hash(:'token_victima')),
  'P0001', 'La invitación no es válida.', 'C2. el hash no funciona como token');
-- Alguien registrado con el correo de la víctima, sin confirmarlo.
select pg_temp.login_as(:'atacante');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_victima'),
  'P0001', 'Confirma tu correo antes de aceptar la invitación.', 'C3. una cuenta sin confirmar con el mismo correo no acepta');
-- Sin sesión.
select pg_temp.login_anon();
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_victima'),
  '42501', null, 'C4. anon no puede aceptar');
-- La víctima acepta; luego nadie reutiliza el enlace.
select pg_temp.login_as(:'victima');
select is(public.accept_invitation(:'token_victima'), :'org_a'::uuid, 'C5. la víctima sí acepta su invitación');
select pg_temp.login_as(:'outsider');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_victima'),
  'P0001', 'Esta invitación ya fue usada.', 'C6. el enlace usado no se reutiliza');
-- Una invitación revocada por el owner deja de servir.
select pg_temp.login_as(:'owner_a');
update public.organization_invitations set revoked_at = now() where email = 'test.owner.b@example.com';
select pg_temp.login_as(:'owner_b');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_owner_b'),
  'P0001', 'Esta invitación fue cancelada.', 'C7. una invitación revocada no se acepta');
select is((select count(*)::int from public.organization_members where organization_id = :'org_a' and user_id = :'owner_b'), 0,
  'C8. owner_b no quedó en la Org A');

-- ── D. Leer el token o su hash ──────────────────────────────────────────────
select pg_temp.login_as(:'owner_a');
select throws_ok('select token_hash from public.organization_invitations', '42501', null,
  'D1. ni el owner lee token_hash');
select throws_ok('select * from public.organization_invitations', '42501', null,
  'D2. select * falla (no hay privilegio sobre token_hash)');
select throws_ok('select to_jsonb(i) from public.organization_invitations i', '42501', null,
  'D3. la referencia a la fila completa (to_jsonb) falla');
select throws_ok(format($$select id from public.organization_invitations where token_hash = %L$$, pg_temp.token_hash(:'token_victima')),
  '42501', null, 'D4. no se puede filtrar por token_hash (oráculo)');
select throws_ok('select id from public.organization_invitations order by token_hash', '42501', null,
  'D5. no se puede ordenar por token_hash (oráculo)');
select throws_ok($$select id from public.organization_invitations where token_hash like 'a%'$$, '42501', null,
  'D6. no se puede adivinar el hash por prefijo');
select is((select count(*)::int from public.audit_logs
           where table_name = 'organization_invitations' and (changes ? 'token_hash')), 0,
  'D7. la bitácora no guarda token_hash');
select is((select count(*)::int from public.audit_logs
           where table_name = 'organization_invitations' and changes::text like '%' || pg_temp.token_hash(:'token_victima') || '%'), 0,
  'D8. el hash no aparece en ningún campo de la bitácora');
select pg_temp.login_anon();
select is((select count(*)::int from public.get_invitation(pg_temp.token_hash(:'token_owner_b'))), 0,
  'D9. get_invitation con el hash no devuelve nada');
select is((select count(*)::int from public.get_invitation('')), 0, 'D10. get_invitation con token vacío no devuelve nada');
select is((select count(*)::int from public.get_invitation(null)), 0, 'D11. get_invitation con null no devuelve nada');

-- ── E. Invitaciones de quien ya no está en el negocio ───────────────────────
-- admin_a invita a un tercero y el owner lo saca del negocio: la invitación se revoca sola
-- (decisión del usuario, 2026-11-17; pruebas completas en 080_invitation_revocation).
\set tercero 'eeeeeeee-0000-4000-8000-000000000003'
select pg_temp.logout();
insert into auth.users (id, aud, role, email, email_confirmed_at) values
  (:'tercero', 'authenticated', 'authenticated', 'tercero@example.com', now());
select pg_temp.login_as(:'admin_a');
select public.create_invitation(:'org_a', 'tercero@example.com', 'member') as token_tercero \gset
select pg_temp.login_as(:'owner_a');
delete from public.organization_members where organization_id = :'org_a' and user_id = :'admin_a';
select pg_temp.login_as(:'tercero');
select throws_ok(format($$select public.accept_invitation(%L)$$, :'token_tercero'),
  'P0001', 'Esta invitación fue cancelada.', 'E1. la invitación de un admin que ya salió del negocio deja de servir');

select * from finish();
rollback;
