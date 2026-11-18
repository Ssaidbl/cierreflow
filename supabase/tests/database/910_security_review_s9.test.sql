-- Revisión de seguridad independiente (sesión 9). Cada prueba afirma el comportamiento SEGURO: si falla,
-- demuestra un hallazgo. Sin marcas TODO: los hallazgos
-- (docs/SECURITY.md §8) se corrigieron en la sesión 9 (S9-3: 20261118010000_audit_and_search_privacy.sql).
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

-- ── 2. La bitácora no guarda datos personales (S9-3, decisión del usuario) ──
-- En tablas con datos personales (contacts, leads, organizations) audit_logs guarda solo QUÉ campos cambiaron
-- (cada campo con el valor `true`), quién y cuándo; nunca el valor anterior ni el nuevo. En
-- organization_invitations, el correo invitado tampoco (el rol sí: no es un dato personal y la bitácora del
-- equipo lo necesita). Las demás tablas (equipo, embudo, configuración) conservan sus valores.

-- Solo valores `true` en todas las filas de una tabla redactada.
create function pg_temp.only_field_names(p_table text) returns boolean language sql as $$
  select coalesce(bool_and(v = 'true'::jsonb), true)
  from public.audit_logs a, jsonb_each(a.changes) as e(k, v)
  where a.table_name = p_table
$$;

-- Espacio para invitar (la Org A ya tiene 3 de 3 miembros en el plan free).
update public.plans set max_members = 10 where code = 'free';

select pg_temp.login_as(:'member_a');
insert into public.contacts (organization_id, first_name, last_name, email, phone, company_name, job_title)
values (:'org_a', 'Juana', 'Privada', 'juana.privada@example.com', '+525511112222', 'Empresa Privada', 'Gerente');
select id as contact_j from public.contacts where email = 'juana.privada@example.com' \gset
update public.contacts set phone = '+525533334444', first_name = 'Juanita' where id = :'contact_j';
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, lost_reason)
values (:'org_a', :'contact_j', :'pipeline_a', :'stage_a_new', 'Servicio para Juana Privada', 1500, null);
select id as lead_j from public.leads where contact_id = :'contact_j' \gset
update public.leads set stage_id = :'stage_a_lost', lost_reason = 'Juana se fue con otro taller' where id = :'lead_j';
select pg_temp.login_as(:'admin_a');
update public.leads set deleted_at = now() where id = :'lead_j';
update public.organizations set tax_id = 'PERJ800101AB1', business_phone = '+525599998888',
  address_line = 'Calle Privada 123' where id = :'org_a';
select public.create_invitation(:'org_a', 'invitada.privada@example.com', 'member');
select pg_temp.logout();

select is((select count(*)::int from public.audit_logs
           where table_name in ('contacts', 'leads', 'organizations', 'organization_invitations')
             and changes::text ~ '(juana|Juanita|Privada|privada|\+5255111|\+5255333|\+5255999|PERJ800101|Calle Privada|Empresa Privada|Gerente|otro taller)'),
  0, '2.1 ningún valor personal del contacto, la oportunidad, el negocio o la invitación queda en changes');
select ok(pg_temp.only_field_names('contacts'), '2.2 contactos: solo nombres de campo');
select ok(pg_temp.only_field_names('leads'), '2.3 oportunidades: solo nombres de campo');
select ok(pg_temp.only_field_names('organizations'), '2.4 negocio: solo nombres de campo');
select is((select changes from public.audit_logs
           where table_name = 'contacts' and action = 'update' and record_id = :'contact_j'),
  '{"phone": true, "first_name": true}'::jsonb, '2.5 la edición dice qué campos cambiaron, sin valores');
select ok((select actor_id = :'member_a' and created_at is not null from public.audit_logs
           where table_name = 'contacts' and action = 'update' and record_id = :'contact_j'),
  '2.6 y quién y cuándo');
select is((select array_agg(action order by id) from public.audit_logs
           where table_name = 'leads' and record_id = :'lead_j'),
  array['insert', 'update', 'soft_delete'], '2.7 las acciones (crear, cambiar, borrar) se siguen distinguiendo');
select is((select changes from public.audit_logs
           where table_name = 'organizations' and action = 'update' and record_id = :'org_a'),
  '{"tax_id": true, "address_line": true, "business_phone": true}'::jsonb, '2.8 negocio: RFC, dirección y teléfono sin valores');

select is((select changes -> 'email' from public.audit_logs
           where table_name = 'organization_invitations' and action = 'invitation_create'
             and subject_label = 'invitada.privada@example.com'),
  'true'::jsonb, '2.9 invitación: el correo no se copia a changes');
select is((select changes -> 'role' from public.audit_logs
           where table_name = 'organization_invitations' and action = 'invitation_create'
             and subject_label = 'invitada.privada@example.com'),
  '[null, "member"]'::jsonb, '2.10 invitación: el rol sí (la bitácora del equipo dice "como Miembro")');
select is((select count(*)::int from public.audit_logs
           where table_name = 'organization_invitations' and changes::text like '%@%'),
  0, '2.11 ningún correo en changes de invitaciones');

-- Lo que no es personal conserva sus valores (la bitácora del equipo y del embudo se sigue entendiendo).
select pg_temp.login_as(:'owner_a');
select public.change_member_role(:'org_a', :'member_a', 'admin');
update public.pipeline_stages set name = 'Primer contacto' where id = :'stage_a_new';
select pg_temp.logout();
select is((select changes -> 'role' from public.audit_logs
           where action = 'role_change' and record_id = :'member_a'),
  '["member", "admin"]'::jsonb, '2.12 cambio de rol: conserva de qué rol a qué rol');
select is((select changes -> 'name' from public.audit_logs
           where table_name = 'pipeline_stages' and action = 'update' and record_id = :'stage_a_new'),
  '["Nuevo", "Primer contacto"]'::jsonb, '2.13 etapa renombrada: conserva el nombre anterior y el nuevo');

-- La limpieza de los registros que ya existían usa la misma función que el trigger.
select is(private.redact_audit_changes('contacts',
            '{"email": [null, "a@example.com"], "phone": ["+525511112222", null]}'::jsonb),
  '{"email": true, "phone": true}'::jsonb, '2.14 un registro viejo de contactos queda solo con los campos');
select is(private.redact_audit_changes('organization_invitations',
            '{"email": [null, "a@example.com"], "email_normalized": [null, "a@example.com"], "role": [null, "admin"]}'::jsonb),
  '{"email": true, "email_normalized": true, "role": [null, "admin"]}'::jsonb,
  '2.15 un registro viejo de invitaciones pierde el correo y conserva el rol');
select is(private.redact_audit_changes('pipeline_stages', '{"name": ["A", "B"]}'::jsonb),
  '{"name": ["A", "B"]}'::jsonb, '2.16 una tabla sin datos personales no cambia');
select is(private.redact_audit_changes('contacts', '{}'::jsonb), '{}'::jsonb, '2.17 sin cambios, objeto vacío');
-- Toda la tabla (seed, pruebas anteriores y registros previos a la migración) queda limpia.
select is((select count(*)::int from public.audit_logs a
           where a.changes <> private.redact_audit_changes(a.table_name, a.changes)),
  0, '2.18 no queda ningún registro con valores personales en audit_logs');
select ok(not has_function_privilege('authenticated', 'private.redact_audit_changes(text, jsonb)', 'EXECUTE'),
  '2.19 authenticated no ejecuta redact_audit_changes');

select * from finish();
rollback;
