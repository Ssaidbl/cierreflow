-- Búsquedas por RPC (sesión 9, hallazgo S9-4, decisión del usuario): search_contacts, search_leads y
-- find_contact_duplicates reciben el término, el correo o el teléfono en el CUERPO de un POST, no en la URL.
-- Son security INVOKER: devuelven solo lo que la RLS de quien llama ya deja ver.
begin;
\ir _fixtures.psql

select no_plan();

-- Datos de prueba en la Org A y la Org B.
insert into public.contacts (organization_id, first_name, last_name, email, phone, company_name, created_by) values
  (:'org_a', 'José', 'Búsqueda', 'jose.busqueda@example.com', '+525512340001', 'Refacciones Demo', :'owner_a'),
  (:'org_a', 'Ana', '100% Real', 'ana.real@example.com', '+525512340002', null, :'owner_a'),
  (:'org_a', 'Borrada', 'Papelera', 'borrada@example.com', '+525512340003', null, :'owner_a'),
  (:'org_b', 'José', 'De B', 'jose.b@example.com', '+525512340001', null, :'owner_b');
select id as c_jose from public.contacts where email = 'jose.busqueda@example.com' \gset
select id as c_ana from public.contacts where email = 'ana.real@example.com' \gset
select id as c_borrada from public.contacts where email = 'borrada@example.com' \gset
update public.contacts set deleted_at = now() where id = :'c_borrada';
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, created_by) values
  (:'org_a', :'c_jose', :'pipeline_a', :'stage_a_new', 'Afinación de prueba', :'owner_a');
select id as c_jose_b from public.contacts where email = 'jose.b@example.com' \gset
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, created_by) values
  (:'org_b', :'c_jose_b', :'pipeline_b', :'stage_b_new', 'Afinación de B', :'owner_b');

-- ── Estructura ──────────────────────────────────────────────────────────────
select ok(not p.prosecdef, format('1.%s %s es security invoker', row_number() over (), p.proname))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('search_contacts', 'search_leads', 'find_contact_duplicates');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('search_contacts', 'search_leads', 'find_contact_duplicates')
             and has_function_privilege('anon', p.oid, 'EXECUTE')),
  0, '1.4 anon no ejecuta ninguna');

-- ── search_contacts ─────────────────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select is((select array_agg(email order by email) from public.search_contacts(:'org_a', 'jose')),
  array['jose.busqueda@example.com'], '2.1 encuentra por nombre sin acento (search_text)');
select is((select array_agg(email order by email) from public.search_contacts(:'org_a', '+525512340002')),
  array['ana.real@example.com'], '2.2 encuentra por teléfono');
select is((select array_agg(email order by email) from public.search_contacts(:'org_a', 'refacciones')),
  array['jose.busqueda@example.com'], '2.3 encuentra por empresa');
select is((select count(*)::int from public.search_contacts(:'org_a', '_')), 0,
  '2.4 "_" se busca como texto, no como comodín (con LIKE encontraría todos)');
select is((select array_agg(email order by email) from public.search_contacts(:'org_a', '100%')),
  array['ana.real@example.com'], '2.5 un término con % encuentra el texto literal');
select is((select count(*)::int from public.search_contacts(:'org_a', null)),
  (select count(*)::int from public.contacts where organization_id = :'org_a' and deleted_at is null),
  '2.6 sin término devuelve todos los visibles');
select is((select count(*)::int from public.search_contacts(:'org_a', 'borrada')), 0,
  '2.7 un member no encuentra contactos en la papelera (RLS)');
select is((select count(*)::int from public.search_contacts(:'org_b', 'jose')), 0,
  '2.8 un member de A no encuentra nada de B aunque pase su id');
select pg_temp.login_as(:'admin_a');
select is((select count(*)::int from public.search_contacts(:'org_a', 'borrada')), 1,
  '2.9 un admin sí encuentra la papelera (la interfaz filtra deleted_at)');
select pg_temp.login_as(:'owner_b');
select is((select count(*)::int from public.search_contacts(:'org_a', null)), 0,
  '2.10 owner_b no obtiene ningún contacto de A');
select pg_temp.login_as(:'outsider');
select is((select count(*)::int from public.search_contacts(:'org_a', 'jose')), 0, '2.11 outsider: nada');
select pg_temp.login_anon();
select throws_ok(format($$select * from public.search_contacts(%L, 'jose')$$, :'org_a'), '42501', null,
  '2.12 anon no la ejecuta');

-- ── search_leads ────────────────────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select is((select array_agg(title order by title) from public.search_leads(:'org_a', 'afinacion')),
  array['Afinación de prueba'], '3.1 encuentra por servicio sin acento');
select is((select array_agg(title order by title) from public.search_leads(:'org_a', 'jose busqueda')),
  array['Afinación de prueba'], '3.2 encuentra por el contacto');
select is((select count(*)::int from public.search_leads(:'org_a', '%')), 0, '3.3 "%" no es comodín');
select is((select count(*)::int from public.search_leads(:'org_b', 'afinacion')), 0,
  '3.4 un member de A no encuentra oportunidades de B');
select pg_temp.login_as(:'owner_b');
select is((select count(*)::int from public.search_leads(:'org_a', null)), 0, '3.5 owner_b: nada de A');
select is((select array_agg(title) from public.search_leads(:'org_b', 'afinacion')),
  array['Afinación de B'], '3.6 owner_b encuentra las suyas');

-- ── find_contact_duplicates ─────────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select is((select array_agg(reason || ':' || email order by reason)
           from public.find_contact_duplicates(:'org_a', ' JOSE.Busqueda@example.com ', null, null, null)),
  array['email:jose.busqueda@example.com'], '4.1 mismo correo con otras mayúsculas y espacios');
select is((select array_agg(reason || ':' || email order by reason)
           from public.find_contact_duplicates(:'org_a', null, '+525512340001', null, null)),
  array['phone:jose.busqueda@example.com'], '4.2 mismo teléfono (solo de A, no el de B)');
select is((select array_agg(reason || ':' || email order by reason)
           from public.find_contact_duplicates(:'org_a', null, null, 'josé búsqueda', null)),
  array['name:jose.busqueda@example.com'], '4.3 mismo nombre sin importar mayúsculas');
select is((select array_agg(reason order by reason)
           from public.find_contact_duplicates(:'org_a', 'jose.busqueda@example.com', '+525512340001', 'José Búsqueda', null)),
  array['email'], '4.4 un contacto que coincide en todo aparece una vez, con la primera razón (correo)');
select is((select count(*)::int
           from public.find_contact_duplicates(:'org_a', 'jose.busqueda@example.com', null, null, :'c_jose')),
  0, '4.5 al editar, el propio contacto no cuenta');
select is((select count(*)::int
           from public.find_contact_duplicates(:'org_a', 'borrada@example.com', '+525512340003', null, null)),
  0, '4.6 un contacto en la papelera no es duplicado');
select is((select count(*)::int from public.find_contact_duplicates(:'org_a', null, null, '%', null)), 0,
  '4.7 "%" en el nombre no es comodín');
select is((select count(*)::int from public.find_contact_duplicates(:'org_a', null, null, null, null)), 0,
  '4.8 sin datos, sin resultados');
select pg_temp.login_as(:'owner_b');
select is((select count(*)::int
           from public.find_contact_duplicates(:'org_a', 'jose.busqueda@example.com', '+525512340001', 'José Búsqueda', null)),
  0, '4.9 owner_b no averigua si A tiene un contacto con ese correo o teléfono');
select pg_temp.logout();

select * from finish();
rollback;
