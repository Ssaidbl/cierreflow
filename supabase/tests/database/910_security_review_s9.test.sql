-- Revisión de seguridad independiente (sesión 9). Cada prueba afirma el comportamiento SEGURO: si falla,
-- demuestra un hallazgo. Las marcadas como TODO son hallazgos comprobados que esperan una decisión del usuario
-- (docs/SECURITY.md §8): fallan a propósito ("not ok … # TODO") sin romper la suite.
--   1. Límite de 2 negocios como propietario (decisión del usuario, 2026-11-17) también al transferir.
--   2. Datos personales de contactos en la bitácora (audit_logs).
begin;
\ir _fixtures.psql

select no_plan();

\set extra 'fddddddd-0000-4000-8000-000000000001'
\set uno   'fddddddd-0000-4000-8000-000000000002'
insert into auth.users (id, aud, role, email, email_confirmed_at) values
  (:'extra', 'authenticated', 'authenticated', 'test.extra@example.com', now()),
  (:'uno',   'authenticated', 'authenticated', 'test.uno@example.com', now());

-- ── 1. transfer_ownership respeta el máximo de 2 negocios como propietario ──
-- owner_b ya es owner de la Org B; crea un segundo negocio y llega al máximo.
select pg_temp.login_as(:'owner_b');
select public.create_organization('Org B2') as org_b2 \gset
select throws_ok($$select public.create_organization('Org B3')$$, 'P0001',
  'Ya eres propietario de 2 negocios, el máximo permitido.',
  '1.1 owner_b (2 negocios) no crea un tercero');

-- `extra` crea su negocio y owner_b entra como member (en la app, con accept_invitation).
select pg_temp.login_as(:'extra');
select public.create_organization('Org Extra') as org_x \gset
select pg_temp.logout();
insert into public.organization_members (organization_id, user_id, role) values (:'org_x', :'owner_b', 'member');

select pg_temp.login_as(:'extra');
select throws_ok(format($$select public.transfer_ownership(%L, %L)$$, :'org_x', :'owner_b'), 'P0001',
  'Esa persona ya es propietaria de 2 negocios, el máximo permitido.',
  '1.2 transferir a quien ya es owner de 2 negocios falla (antes lo dejaba con 3)');
select pg_temp.logout();
select is((select count(*)::int from public.organization_members where user_id = :'owner_b' and role = 'owner'), 2,
  '1.3 owner_b sigue siendo owner de exactamente 2 negocios');
select is((select role from public.organization_members where organization_id = :'org_x' and user_id = :'extra'),
  'owner', '1.4 el negocio conserva a su owner');

-- Con 1 negocio propio, recibir la propiedad de otro sí se permite (queda en 2).
select pg_temp.login_as(:'uno');
select public.create_organization('Org Uno') as org_uno \gset
select pg_temp.logout();
insert into public.organization_members (organization_id, user_id, role) values (:'org_x', :'uno', 'member');
select pg_temp.login_as(:'extra');
select lives_ok(format($$select public.transfer_ownership(%L, %L)$$, :'org_x', :'uno'),
  '1.5 transferir a quien es owner de 1 negocio funciona');
select pg_temp.logout();
select is((select count(*)::int from public.organization_members where user_id = :'uno' and role = 'owner'), 2,
  '1.6 el nuevo owner queda con 2 negocios');

-- La validación no se puede usar para sondear a alguien que no es miembro del negocio: responde lo mismo
-- que para cualquier persona ajena.
select pg_temp.login_as(:'owner_a');
select throws_ok(format($$select public.transfer_ownership(%L, %L)$$, :'org_a', :'owner_b'), 'P0001',
  'Esa persona no es miembro del negocio.',
  '1.7 owner_a no averigua cuántos negocios tiene alguien ajeno');
select pg_temp.logout();

-- ── 2. La bitácora no guarda datos personales de los contactos ──────────────
-- La bitácora no muestra contactos (src/features/settings/audit.ts) y su purga a 12 meses no existe todavía.
-- Hoy cada alta o edición copia nombre, correo y teléfono (y el valor anterior) a audit_logs, donde quedan
-- aunque el contacto se borre. Pendiente de decisión del usuario (SECURITY.md §8, hallazgo S9-3).
select pg_temp.login_as(:'member_a');
insert into public.contacts (organization_id, first_name, last_name, email, phone)
values (:'org_a', 'Juana', 'Privada', 'juana.privada@example.com', '+525511112222');
update public.contacts set phone = '+525533334444' where email = 'juana.privada@example.com';
select pg_temp.logout();

select todo_start('S9-3: pendiente de decisión del usuario (qué guarda la bitácora de los contactos)');
select is((select count(*)::int from public.audit_logs
           where table_name = 'contacts'
             and changes::text ~ '(juana\.privada@example\.com|\+525511112222|\+525533334444|Privada)'),
  0, '2.1 audit_logs no copia correo, teléfono ni nombre de un contacto');
select todo_end();

select * from finish();
rollback;
