-- Importación de contactos desde un archivo (piloto, 2026-11-19; diseño §1.6 y §1.7).
-- public.import_contacts(p_organization_id, p_rows, p_request_id, p_dry_run) normaliza y valida cada fila en SQL,
-- detecta duplicados contra los contactos ACTIVOS del negocio y dentro del mismo archivo y respeta el límite de
-- contactos del plan. La revisión (dry run) no escribe nada. La importación real inserta las filas listas, deja UNA
-- sola entrada resumida en la bitácora (sin datos personales) y guarda el resultado en public.contact_imports; con
-- el mismo request_id devuelve ese resultado sin importar nada otra vez. Solo Owner y Admin importan y ven el
-- registro. La respuesta nunca incluye valores (correos, teléfonos, nombres).
begin;
\ir _fixtures.psql

select plan(82);

\set req_a     'f1111111-0000-4000-8000-000000000001'
\set req_limit 'f1111111-0000-4000-8000-000000000002'
\set req_fit   'f1111111-0000-4000-8000-000000000003'
\set req_x     'f1111111-0000-4000-8000-000000000009'
\set no_org    'f2222222-0000-4000-8000-000000000001'
\set rows_one  '[{"row": 2, "first_name": "Prueba Permisos"}]'

-- Resumen de cada fila de la respuesta, en el orden en que vienen: "fila estado [campo] [código] [de la fila N]".
-- El código solo se muestra en las inválidas (el diseño no define código para los duplicados).
create function pg_temp.row_summary(p_result jsonb) returns text[] language sql immutable as $$
  select coalesce(array_agg(concat_ws(' ', e ->> 'row', e ->> 'status', e ->> 'field',
                                      case when e ->> 'status' = 'invalid' then e ->> 'code' end,
                                      'de la fila ' || (e ->> 'of_row'))
                            order by i), '{}')
  from jsonb_array_elements(p_result -> 'rows') with ordinality as t(e, i)
$$;

-- Solo algunas llaves de la respuesta (para comparar conteos sin depender de las demás).
create function pg_temp.pick(p_result jsonb, p_keys text[]) returns jsonb language sql immutable as $$
  select jsonb_object_agg(k, coalesce(p_result -> k, 'null'::jsonb)) from unnest(p_keys) as k
$$;

-- Cuáles de los textos aparecen (sin importar mayúsculas) en un texto. '{}' = ninguno.
create function pg_temp.leaks(p_text text, p_needles text[]) returns text[] language sql immutable as $$
  select coalesce(array_agg(n order by n), '{}') from unnest(p_needles) as n
  where strpos(lower(p_text), lower(n)) > 0
$$;

grant execute on function pg_temp.row_summary(jsonb), pg_temp.pick(jsonb, text[]), pg_temp.leaks(text, text[])
  to authenticated;

-- ── 1. Estructura ───────────────────────────────────────────────────────────
select has_function('public', 'import_contacts', array['uuid', 'jsonb', 'uuid', 'boolean'],
  '1.1 existe public.import_contacts(uuid, jsonb, uuid, boolean)');
select function_returns('public', 'import_contacts', array['uuid', 'jsonb', 'uuid', 'boolean'], 'jsonb',
  '1.2 devuelve jsonb');
select ok((select prosecdef and 'search_path=""' = any (coalesce(proconfig, '{}'))
           from pg_proc where oid = 'public.import_contacts(uuid, jsonb, uuid, boolean)'::regprocedure),
  '1.3 es security definer con search_path vacío');
select ok(has_function_privilege('authenticated', 'public.import_contacts(uuid, jsonb, uuid, boolean)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.import_contacts(uuid, jsonb, uuid, boolean)', 'EXECUTE'),
  '1.4 la ejecuta authenticated; anon no');
select has_table('public', 'contact_imports', '1.5 existe public.contact_imports');
select columns_are('public', 'contact_imports',
  array['id', 'organization_id', 'request_id', 'created_by', 'created_at', 'total_rows', 'imported', 'duplicates',
        'invalid', 'result'],
  '1.6 contact_imports solo guarda quién, cuándo, conteos y el resultado (sin columnas con datos de contactos)');
select ok((select relrowsecurity from pg_class where oid = 'public.contact_imports'::regclass),
  '1.7 contact_imports tiene RLS');
select policies_are('public', 'contact_imports', array['contact_imports_select'],
  '1.8 contact_imports solo tiene política de lectura');
select ok(has_table_privilege('authenticated', 'public.contact_imports', 'SELECT')
          and not has_any_column_privilege('anon', 'public.contact_imports', 'SELECT'),
  '1.9 authenticated puede leer contact_imports (la RLS decide qué filas); anon no');
select ok(not has_any_column_privilege('authenticated', 'public.contact_imports', 'INSERT')
          and not has_any_column_privilege('authenticated', 'public.contact_imports', 'UPDATE')
          and not has_table_privilege('authenticated', 'public.contact_imports', 'DELETE')
          and not has_table_privilege('authenticated', 'public.contact_imports', 'TRUNCATE'),
  '1.10 authenticated no inserta, cambia ni borra en contact_imports (solo escribe la RPC)');
select ok(exists (
    select 1 from pg_index i
    where i.indrelid = 'public.contact_imports'::regclass and i.indisunique and i.indpred is null
      and (select array_agg(a.attname::text order by k.n)
           from unnest(i.indkey::int2[]) with ordinality as k(attnum, n)
           join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum)
          = array['organization_id', 'request_id']),
  '1.11 un request_id se registra una sola vez por negocio: único (organization_id, request_id)');

-- ── Escenario ───────────────────────────────────────────────────────────────
-- Org A: un contacto con correo, uno con teléfono, uno con el celular +52 55 1234 5678 y uno en la papelera.
-- Org B: un contacto con un correo que en Org A no existe.
insert into public.contacts (organization_id, first_name, email, phone, deleted_at) values
  (:'org_a', 'Existente Correo', 'ya.existe@example.com', null, null),
  (:'org_a', 'Existente Telefono', null, '+525511112222', null),
  (:'org_a', 'Existente Celular', null, '+525512345678', null),
  (:'org_a', 'Existente en papelera', 'papelera@example.com', null, now()),
  (:'org_b', 'Contacto de B', 'solo.b@example.com', null, null);

-- ── 2. Quién puede importar ─────────────────────────────────────────────────
select pg_temp.login_anon();
select throws_ok(format('select public.import_contacts(%L, %L::jsonb, %L, false)', :'org_a', :'rows_one', :'req_x'),
  '42501', null, '2.1 sin sesión (anon) no se puede importar');
select pg_temp.logout();
select throws_ok(format('select public.import_contacts(%L, %L::jsonb, %L, false)', :'org_a', :'rows_one', :'req_x'),
  '42501', 'Debes iniciar sesión.', '2.2 sin usuario (auth.uid() vacío) pide iniciar sesión');

select pg_temp.login_as(:'member_a');
select throws_ok(format('select public.import_contacts(%L, %L::jsonb, null, true)', :'org_a', :'rows_one'),
  '42501', 'Solo el propietario o un administrador puede importar contactos.',
  '2.3 un miembro no puede importar, ni siquiera revisar el archivo');
select pg_temp.login_as(:'owner_b');
select throws_ok(format('select public.import_contacts(%L, %L::jsonb, %L, false)', :'org_a', :'rows_one', :'req_x'),
  '42501', 'Solo el propietario o un administrador puede importar contactos.',
  '2.4 el owner de Org B no puede importar en Org A');
select pg_temp.login_as(:'outsider');
select throws_ok(format('select public.import_contacts(%L, %L::jsonb, null, true)', :'org_a', :'rows_one'),
  '42501', 'Solo el propietario o un administrador puede importar contactos.',
  '2.5 alguien sin negocio tampoco');
select pg_temp.login_as(:'owner_a');
select throws_ok(format('select public.import_contacts(%L, %L::jsonb, null, true)', :'no_org', :'rows_one'),
  '42501', 'Solo el propietario o un administrador puede importar contactos.',
  '2.6 un negocio que no existe responde lo mismo (no revela si existe)');
select lives_ok(format('select public.import_contacts(%L, %L::jsonb, null, true)', :'org_a', :'rows_one'),
  '2.7 el owner sí puede');
select pg_temp.login_as(:'admin_a');
select lives_ok(format('select public.import_contacts(%L, %L::jsonb, null, true)', :'org_a', :'rows_one'),
  '2.8 y el admin también');

-- ── 3. El archivo ───────────────────────────────────────────────────────────
select pg_temp.login_as(:'owner_a');
select throws_ok(format('select public.import_contacts(%L, %L::jsonb, null, true)', :'org_a', '[]'),
  '22023', 'El archivo debe tener entre 1 y 1,000 filas con datos.', '3.1 un archivo sin filas se rechaza');
select throws_ok(format('select public.import_contacts(%L, %L::jsonb, null, true)', :'org_a',
                        '{"row": 2, "first_name": "Objeto suelto"}'),
  '22023', 'El archivo debe tener entre 1 y 1,000 filas con datos.', '3.2 si no es una lista de filas, se rechaza');
select throws_ok(format('select public.import_contacts(%L, null, null, true)', :'org_a'),
  '22023', 'El archivo debe tener entre 1 y 1,000 filas con datos.', '3.3 sin filas (null) se rechaza');
select throws_ok(format($$select public.import_contacts(%L, (select jsonb_agg(jsonb_build_object('row', g + 1,
                          'first_name', 'Fila ' || g)) from generate_series(1, 1001) as g), null, true)$$, :'org_a'),
  '22023', 'El archivo debe tener entre 1 y 1,000 filas con datos.', '3.4 1,001 filas son demasiadas');
select is(pg_temp.pick(public.import_contacts(:'org_a', (select jsonb_agg(jsonb_build_object('row', g + 1,
                 'first_name', 'Fila ' || g)) from generate_series(1, 1000) as g), null, true),
                      array['total_rows', 'ready', 'invalid']),
  '{"total_rows": 1000, "ready": 1000, "invalid": 0}'::jsonb, '3.5 1,000 filas sí se aceptan (las 1,000 quedan listas)');
select throws_ok(format('select public.import_contacts(%L, %L::jsonb)', :'org_a', :'rows_one'),
  '22023', 'Falta el identificador de la importación.',
  '3.6 la importación real (la opción por omisión) exige request_id');
select pg_temp.logout();

-- ── 4. Revisión (dry run) de un archivo con filas de todo tipo ──────────────
-- Fila  2: válida; nombre con espacios, correo con mayúsculas y espacio, teléfono con espacios.
-- Fila  3: sin nombre (solo espacios).            Fila  4: correo inválido.
-- Fila  5: teléfono sin + (la base no lo arregla). Fila  6: origen que no existe.
-- Fila  7: correo de un contacto activo.          Fila  8: teléfono de un contacto activo, con paréntesis y guiones.
-- Fila  9: el correo de la fila 2, con otras mayúsculas.
-- Fila 10: celular viejo +521… que, normalizado, es el de un contacto activo.
-- (no hay fila 11: el archivo la tenía vacía)
-- Fila 12: válida, apellido vacío ('' → null).   Fila 13: correo de un contacto EN LA PAPELERA.
-- Fila 14: correo de un contacto de Org B, origen solo con espacios.
-- Fila 15: el teléfono de la fila 12, con puntos.
-- Fila 16: el correo de la fila 3 (que era inválida, así que esta es la primera válida) y celular viejo +521.
select $json$[
  {"row": 2,  "first_name": "  Zuleima ", "last_name": "Prueba", "email": "Zuleima.Prueba@Example.com ",
   "phone": "+52 55 1000 0001", "company_name": "Taller Demo Importado", "source": "referral",
   "notes": "Nota importada de prueba"},
  {"row": 3,  "first_name": "   ", "email": "sin.nombre@example.com"},
  {"row": 4,  "first_name": "Beto", "email": "correo-sin-arroba"},
  {"row": 5,  "first_name": "Carmen", "phone": "5512345678"},
  {"row": 6,  "first_name": "Dario", "source": "tiktok"},
  {"row": 7,  "first_name": "Elena", "email": "YA.EXISTE@example.com"},
  {"row": 8,  "first_name": "Fabian", "phone": "+52 (55) 1111-2222"},
  {"row": 9,  "first_name": "Gloria", "email": "zuleima.PRUEBA@example.COM"},
  {"row": 10, "first_name": "Hugo", "phone": "+5215512345678"},
  {"row": 12, "first_name": "Quetzalli", "last_name": "", "phone": "+525520000003", "source": "whatsapp"},
  {"row": 13, "first_name": "Ximena", "email": "papelera@example.com"},
  {"row": 14, "first_name": "Yolotl", "email": "solo.b@example.com", "source": "  "},
  {"row": 15, "first_name": "Ivan", "phone": "+52.55.2000.0003"},
  {"row": 16, "first_name": "Wendolyne", "email": "sin.nombre@example.com", "phone": "+521 55 3000 0004"}
]$json$::jsonb as rows_mixed \gset

-- Textos de las filas que no deben aparecer en la respuesta, la bitácora ni el registro de la importación.
select array['zuleima', 'quetzalli', 'ximena', 'yolotl', 'wendolyne', 'beto', 'carmen', 'dario', 'elena', 'fabian',
             'gloria', 'hugo', 'ivan', 'prueba', 'taller demo', 'nota importada', '@example', 'correo-sin-arroba',
             'tiktok', '+52', '5512345678', '1000 0001', '3000 0004']::text[] as needles \gset

select count(*)::int as contacts_a from public.contacts where organization_id = :'org_a' \gset
select count(*)::int as usage_a from public.usage_events where organization_id = :'org_a' \gset
select coalesce(max(id), 0) as audit_before from public.audit_logs \gset

select pg_temp.login_as(:'owner_a');
select public.import_contacts(:'org_a', :'rows_mixed', null, true) as dry \gset
select pg_temp.logout();

select is(pg_temp.row_summary(:'dry'),
  array['2 ready',
        '3 invalid first_name required',
        '4 invalid email invalid',
        '5 invalid phone invalid',
        '6 invalid source invalid',
        '7 duplicate_existing email',
        '8 duplicate_existing phone',
        '9 duplicate_file email de la fila 2',
        '10 duplicate_existing phone',
        '12 ready',
        '13 ready',
        '14 ready',
        '15 duplicate_file phone de la fila 12',
        '16 ready'],
  '4.1 cada fila trae su estado, en el mismo orden del archivo (duplicados con el campo, inválidas con campo y código)');
select is(pg_temp.pick(:'dry', array['total_rows', 'ready', 'duplicates', 'invalid']),
  '{"total_rows": 14, "ready": 5, "duplicates": 5, "invalid": 4}'::jsonb,
  '4.2 cuenta 14 filas: 5 listas, 5 duplicadas y 4 con errores');
select ok((:'dry'::jsonb ->> 'dry_run')::boolean and (:'dry'::jsonb ->> 'import_id') is null,
  '4.3 es una revisión: dry_run true y sin import_id');
select is(:'dry'::jsonb -> 'plan',
  jsonb_build_object('max_contacts', (select max_contacts from public.plans where code = 'free'),
                     'active_contacts', 3, 'new_contacts', 5, 'exceeds', false),
  '4.4 informa el plan: 3 contactos activos (el de la papelera no cuenta) y 5 nuevos, sin pasarse');
select is((select count(*)::int from public.contacts where organization_id = :'org_a'), :contacts_a,
  '4.5 la revisión no crea contactos');
select is((select count(*)::int from public.contact_imports where organization_id = :'org_a'), 0,
  '4.6 ni registra una importación');
select ok(not exists (select 1 from public.audit_logs where organization_id = :'org_a' and id > :audit_before)
          and (select count(*) from public.usage_events where organization_id = :'org_a') = :usage_a,
  '4.7 ni escribe en la bitácora ni en los eventos de uso');
select is(pg_temp.leaks(:'dry', :'needles'), '{}'::text[],
  '4.8 la respuesta no trae ningún nombre, correo, teléfono, empresa, nota ni origen del archivo');

-- ── 5. Importación real (admin_a) ───────────────────────────────────────────
select coalesce(array_agg(id), '{}') as ids_before from public.contacts where organization_id = :'org_a' \gset

select pg_temp.login_as(:'admin_a');
select public.import_contacts(:'org_a', :'rows_mixed', :'req_a', false) as imp \gset
select pg_temp.logout();
select :'imp'::jsonb ->> 'import_id' as import_a \gset

select is(pg_temp.row_summary(:'imp'),
  array['2 imported',
        '3 invalid first_name required',
        '4 invalid email invalid',
        '5 invalid phone invalid',
        '6 invalid source invalid',
        '7 duplicate_existing email',
        '8 duplicate_existing phone',
        '9 duplicate_file email de la fila 2',
        '10 duplicate_existing phone',
        '12 imported',
        '13 imported',
        '14 imported',
        '15 duplicate_file phone de la fila 12',
        '16 imported'],
  '5.1 las filas listas quedan importadas; las demás, igual que en la revisión');
select is(pg_temp.pick(:'imp', array['total_rows', 'imported', 'duplicates', 'invalid', 'dry_run', 'replayed']),
  '{"total_rows": 14, "imported": 5, "duplicates": 5, "invalid": 4, "dry_run": false, "replayed": false}'::jsonb,
  '5.2 importa 5, omite 5 duplicados y 4 con errores; no es revisión ni repetición');
select results_eq(
  format($$ select organization_id, request_id, created_by, total_rows, imported, duplicates, invalid
            from public.contact_imports where id = %L $$, :'import_a'),
  format($$ values (%L::uuid, %L::uuid, %L::uuid, 14, 5, 5, 4) $$, :'org_a', :'req_a', :'admin_a'),
  '5.3 queda registrada en contact_imports (import_id), con su request_id, quién la hizo y los conteos');
select ok((select jsonb_typeof(result) = 'object' and result -> 'rows' = :'imp'::jsonb -> 'rows'
           from public.contact_imports where id = :'import_a'),
  '5.4 el registro guarda el resultado de cada fila, igual al que se devolvió');
select is((select count(*)::int from public.contacts where organization_id = :'org_a'), :contacts_a + 5,
  '5.5 hay exactamente 5 contactos nuevos en Org A');
select results_eq(
  format($$ select first_name, last_name, email, phone, company_name, source, notes from public.contacts
            where organization_id = %L and not (id = any (%L::uuid[])) order by first_name $$,
         :'org_a', :'ids_before'),
  $$ values ('Quetzalli', null::text, null::text, '+525520000003', null::text, 'whatsapp', null::text),
            ('Wendolyne', null, 'sin.nombre@example.com', '+525530000004', null, null, null),
            ('Ximena', null, 'papelera@example.com', null, null, null, null),
            ('Yolotl', null, 'solo.b@example.com', null, null, null, null),
            ('Zuleima', 'Prueba', 'zuleima.prueba@example.com', '+525510000001', 'Taller Demo Importado',
             'referral', 'Nota importada de prueba') $$,
  '5.6 los datos quedan normalizados: sin espacios sobrantes, vacío → null, correo en minúsculas, teléfono E.164 (+521 → +52)');
select is((select count(*)::int from public.contacts
           where organization_id = :'org_a' and not (id = any (:'ids_before'::uuid[]))
             and created_by = :'admin_a' and owner_id is null and deleted_at is null), 5,
  '5.7 los 5 los creó admin_a, sin responsable y activos');
select results_eq(
  format($$ select table_name, record_id, actor_id, actor_label, subject_label, changes from public.audit_logs
            where organization_id = %L and action = 'contacts_import' $$, :'org_a'),
  format($$ values ('contacts'::text, %L::text, %L::uuid, %L::text, null::text,
                    '{"total_rows": 14, "imported": 5, "duplicates": 5, "invalid": 4}'::jsonb) $$,
         :'import_a', :'admin_a', private.profile_label(:'admin_a')),
  '5.8 la bitácora tiene UNA entrada contacts_import: quién, el import_id y solo los 4 conteos');
select is((select count(*)::int from public.audit_logs
           where table_name = 'contacts'
             and record_id in (select id::text from public.contacts
                               where organization_id = :'org_a' and not (id = any (:'ids_before'::uuid[])))),
  0, '5.9 no hay una entrada de bitácora por cada contacto importado');
select is((select array_agg(action || ' ' || table_name order by id) from public.audit_logs
           where organization_id = :'org_a' and id > :audit_before),
  array['contacts_import contacts'], '5.10 la importación agrega a la bitácora de Org A solo esa entrada');
select is((select count(distinct e.metadata ->> 'record_id')::int
           from public.usage_events e join public.contacts c on c.id::text = e.metadata ->> 'record_id'
           where e.organization_id = :'org_a' and e.event_type = 'contact.created' and e.actor_id = :'admin_a'
             and c.organization_id = :'org_a' and not (c.id = any (:'ids_before'::uuid[]))),
  5, '5.11 cada contacto importado tiene su evento de uso contact.created');
select is((select pg_temp.leaks(a.changes::text || c.result::text || :'imp', :'needles')
           from public.audit_logs a join public.contact_imports c on c.id::text = a.record_id
           where a.organization_id = :'org_a' and a.action = 'contacts_import' and c.id = :'import_a'),
  '{}'::text[], '5.12 ni la bitácora, ni el registro, ni la respuesta guardan nombres, correos o teléfonos');

-- ── 6. Un contacto en la papelera no es duplicado ───────────────────────────
select is(jsonb_path_query_first(:'dry'::jsonb, '$.rows[*] ? (@.row == 13)') ->> 'status', 'ready',
  '6.1 en la revisión, el correo de un contacto en la papelera queda listo');
select is(jsonb_path_query_first(:'imp'::jsonb, '$.rows[*] ? (@.row == 13)') ->> 'status', 'imported',
  '6.2 y se importa');
select is((select array_agg(deleted_at is null order by deleted_at is null) from public.contacts
           where organization_id = :'org_a' and email_normalized = 'papelera@example.com'),
  array[false, true], '6.3 el de la papelera sigue ahí y el importado queda activo');

-- ── 7. Repetir la misma importación ─────────────────────────────────────────
select count(*)::int as contacts_a from public.contacts where organization_id = :'org_a' \gset
select count(*)::int as usage_a from public.usage_events where organization_id = :'org_a' \gset
select coalesce(max(id), 0) as audit_mid from public.audit_logs \gset

select pg_temp.login_as(:'admin_a');
select public.import_contacts(:'org_a', :'rows_mixed', :'req_a', false) as replay \gset
select public.import_contacts(:'org_a',
  '[{"row": 2, "first_name": "Nuevo Distinto", "email": "nuevo.distinto@example.com"}]', :'req_a', false) as replay2 \gset
select pg_temp.logout();

select ok((:'replay'::jsonb ->> 'replayed')::boolean, '7.1 con el mismo request_id responde replayed true');
select is(:'replay'::jsonb ->> 'import_id', :'import_a', '7.2 es la misma importación (mismo import_id)');
select is(pg_temp.pick(:'replay', array['total_rows', 'imported', 'duplicates', 'invalid', 'rows']),
  pg_temp.pick(:'imp', array['total_rows', 'imported', 'duplicates', 'invalid', 'rows']),
  '7.3 con los mismos conteos y el mismo resultado por fila');
select ok((:'replay2'::jsonb ->> 'replayed')::boolean and (:'replay2'::jsonb ->> 'imported')::int = 5,
  '7.4 aunque llegue otro archivo con ese request_id, devuelve el resultado guardado');
select ok((select count(*) from public.contacts where organization_id = :'org_a') = :contacts_a
          and not exists (select 1 from public.contacts where first_name = 'Nuevo Distinto'),
  '7.5 repetir no crea ningún contacto');
select ok((select count(*) from public.contact_imports where organization_id = :'org_a') = 1
          and not exists (select 1 from public.audit_logs where organization_id = :'org_a' and id > :audit_mid)
          and (select count(*) from public.usage_events where organization_id = :'org_a') = :usage_a,
  '7.6 ni otro registro de importación, ni entradas en la bitácora, ni eventos de uso');

select pg_temp.login_as(:'owner_b');
select public.import_contacts(:'org_b',
  '[{"row": 2, "first_name": "Wendolyne B", "email": "wendolyne.b@example.com"},
    {"row": 3, "first_name": "Repetido B", "email": "SOLO.B@example.com"}]', :'req_a', false) as imp_b \gset
select pg_temp.logout();

select is(pg_temp.pick(:'imp_b', array['replayed', 'imported', 'duplicates', 'invalid']),
  '{"replayed": false, "imported": 1, "duplicates": 1, "invalid": 0}'::jsonb,
  '7.7 el mismo request_id en Org B es otra importación (y compara solo con los contactos de Org B)');
select ok((:'imp_b'::jsonb ->> 'import_id') is distinct from :'import_a'
          and exists (select 1 from public.contact_imports
                      where organization_id = :'org_b' and request_id = :'req_a' and created_by = :'owner_b'),
  '7.8 con su propio registro en contact_imports');

-- ── 8. Quién ve el registro de importaciones ────────────────────────────────
select pg_temp.login_as(:'owner_a');
select results_eq('select organization_id, request_id from public.contact_imports',
  format('values (%L::uuid, %L::uuid)', :'org_a', :'req_a'), '8.1 el owner ve la importación de su negocio');
select pg_temp.login_as(:'admin_a');
select results_eq('select organization_id, request_id from public.contact_imports',
  format('values (%L::uuid, %L::uuid)', :'org_a', :'req_a'), '8.2 el admin también');
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.contact_imports), 0, '8.3 un miembro no ve ninguna');
select pg_temp.login_as(:'owner_b');
select results_eq('select organization_id from public.contact_imports', format('values (%L::uuid)', :'org_b'),
  '8.4 el owner de Org B solo ve la de su negocio, ninguna de Org A');
select pg_temp.login_as(:'outsider');
select is((select count(*)::int from public.contact_imports), 0, '8.5 alguien sin negocio no ve ninguna');
select pg_temp.login_as(:'owner_a');
select throws_ok(format($$insert into public.contact_imports (organization_id, request_id, total_rows, imported,
                          duplicates, invalid, result) values (%L, %L, 1, 1, 0, 0, '{}')$$, :'org_a', :'req_x'),
  '42501', null, '8.6 ni el owner puede inventar un registro de importación');
select throws_ok(format('update public.contact_imports set imported = 0 where organization_id = %L', :'org_a'),
  '42501', null, '8.7 ni cambiarlo');
select throws_ok(format('delete from public.contact_imports where organization_id = %L', :'org_a'),
  '42501', null, '8.8 ni borrarlo');
select pg_temp.logout();

-- ── 9. Límite de contactos del plan ─────────────────────────────────────────
-- El plan free baja a (activos + 2) solo dentro de esta transacción.
select count(*)::int as active_a from public.contacts where organization_id = :'org_a' and deleted_at is null \gset
update public.plans set max_contacts = :active_a + 2 where code = 'free';
select count(*)::int as contacts_a from public.contacts where organization_id = :'org_a' \gset
select coalesce(max(id), 0) as audit_mid from public.audit_logs \gset
select $json$[
  {"row": 2, "first_name": "Limite Uno", "email": "limite.uno@example.com"},
  {"row": 3, "first_name": "Limite Dos", "email": "limite.dos@example.com"},
  {"row": 4, "first_name": "Limite Tres", "email": "limite.tres@example.com"}
]$json$::jsonb as rows_three \gset
select (:'rows_three'::jsonb - 2) as rows_two \gset

select pg_temp.login_as(:'owner_a');
select public.import_contacts(:'org_a', :'rows_three', null, true) as over \gset
select pg_temp.logout();

select is(:'over'::jsonb -> 'plan',
  jsonb_build_object('max_contacts', :active_a + 2, 'active_contacts', :active_a, 'new_contacts', 3, 'exceeds', true),
  '9.1 la revisión avisa que 3 nuevos rebasan el plan');
select is(pg_temp.row_summary(:'over'), array['2 ready', '3 ready', '4 ready'],
  '9.2 la revisión no bloquea: las filas siguen listas');

select pg_temp.login_as(:'owner_a');
select throws_ok(format('select public.import_contacts(%L, %L::jsonb, %L, false)', :'org_a', :'rows_three', :'req_limit'),
  'P0001', null, '9.3 la importación real que se pasa del plan falla con P0001');
select throws_like(format('select public.import_contacts(%L, %L::jsonb, %L, false)', :'org_a', :'rows_three', :'req_limit'),
  format('Tu plan permite hasta %s contactos.%%%s%%3 nuevos%%%s%%', :active_a + 2, :active_a, 2),
  '9.4 y antes de insertar nada: el mensaje dice el máximo del plan, cuántos hay, cuántos nuevos trae y cuántos caben');
select pg_temp.logout();

select ok((select count(*) from public.contacts where organization_id = :'org_a') = :contacts_a
          and not exists (select 1 from public.contact_imports where request_id = :'req_limit')
          and not exists (select 1 from public.audit_logs where organization_id = :'org_a' and id > :audit_mid),
  '9.5 si se pasa, no importa ninguno (ni registra la importación)');

select pg_temp.login_as(:'owner_a');
select is(public.import_contacts(:'org_a', :'rows_two', null, true) -> 'plan' -> 'exceeds', 'false'::jsonb,
  '9.6 2 nuevos caben justo en el plan');
select is((public.import_contacts(:'org_a', :'rows_two', :'req_fit', false) ->> 'imported')::int, 2,
  '9.7 y se importan');
select pg_temp.logout();
select is((select count(*)::int from public.contacts where organization_id = :'org_a' and deleted_at is null),
  :active_a + 2, '9.8 Org A queda justo en el límite del plan');

-- ── 10. Validación de cada campo, sin devolver los valores ──────────────────
select jsonb_build_array(
  jsonb_build_object('row', 2, 'first_name', 'Rosendo Secreto', 'email', 'rosendo secreto@@correo'),
  jsonb_build_object('row', 3, 'first_name', 'Ofelia Secreta', 'phone', '55-9999-8877'),
  jsonb_build_object('row', 4, 'first_name', repeat('Z', 101)),
  jsonb_build_object('row', 5, 'first_name', 'Largo', 'last_name', repeat('L', 101)),
  jsonb_build_object('row', 6, 'first_name', 'Largo', 'company_name', repeat('K', 151)),
  jsonb_build_object('row', 7, 'first_name', 'Largo', 'notes', repeat('N', 5001)),
  jsonb_build_object('row', 8, 'first_name', 'Largo', 'email', repeat('q', 243) || '@example.com'),
  jsonb_build_object('row', 9, 'first_name', repeat('Y', 100), 'last_name', repeat('M', 100),
                     'company_name', repeat('J', 150), 'notes', repeat('P', 5000),
                     'email', repeat('w', 242) || '@example.com')
) as rows_edge \gset

select pg_temp.login_as(:'owner_a');
select public.import_contacts(:'org_a', :'rows_edge', null, true) as edge \gset
select pg_temp.logout();

select is(pg_temp.row_summary(:'edge'),
  array['2 invalid email invalid',
        '3 invalid phone invalid',
        '4 invalid first_name too_long',
        '5 invalid last_name too_long',
        '6 invalid company_name too_long',
        '7 invalid notes too_long',
        '8 invalid email invalid',
        '9 ready'],
  '10.1 cada campo se valida (nombre 100, apellido 100, empresa 150, notas 5,000, correo 254) y el máximo exacto pasa');
select ok(strpos(:'edge', 'rosendo secreto@@correo') = 0,
  '10.2 la respuesta de una revisión con un correo inválido no incluye ese correo');
select is(pg_temp.leaks(:'edge', array['rosendo', 'ofelia', 'secret', '9999', 'zzzzzzzzzz', 'llllllllll', 'kkkkkkkkkk',
                                       'nnnnnnnnnn', 'qqqqqqqqqq', 'wwwwwwwwww', 'yyyyyyyyyy', 'mmmmmmmmmm',
                                       'jjjjjjjjjj', 'pppppppppp']),
  '{}'::text[], '10.3 ni ningún otro valor de las filas, válidas o no');

-- ── 11. Números de fila ─────────────────────────────────────────────────────
select is(array(select (e ->> 'row')::int from jsonb_array_elements(:'dry'::jsonb -> 'rows') with ordinality as t(e, i)
                order by i),
  array[2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16],
  '11.1 cada fila conserva el número que mandó la app (sin renumerar ni rellenar la fila 11)');

select pg_temp.login_as(:'owner_a');
select public.import_contacts(:'org_a',
  '[{"row": 40, "first_name": "Orden Uno"}, {"row": 7, "first_name": "Orden Dos"}, {"row": 25, "first_name": "Orden Tres"}]',
  null, true) as unordered \gset
select public.import_contacts(:'org_a',
  '[{"row": 0, "first_name": "Fila Cero"}, {"row": 2.5, "first_name": "Fila Decimal"}, {"row": 3, "first_name": "Fila Tres"}]',
  null, true) as bad_rows \gset
select pg_temp.logout();

select is(pg_temp.row_summary(:'unordered'), array['40 ready', '7 ready', '25 ready'],
  '11.2 en el orden en que llegan, aunque los números no vayan en orden');
select is(array(select concat_ws(' ', e ->> 'status', e ->> 'field', e ->> 'code')
                from jsonb_array_elements(:'bad_rows'::jsonb -> 'rows') with ordinality as t(e, i) order by i),
  array['invalid row invalid', 'invalid row invalid', 'ready'],
  '11.3 un número de fila menor que 1 o con decimales es inválido (campo row)');

-- ── 12. Duplicadas entre partes (las marca el navegador) ─────────────────────
-- La importación va por partes de 200 filas: una fila que repite otra de una parte anterior llega sin datos, con
-- duplicate_of_row. La base la cuenta como duplicada del archivo para que la bitácora diga lo mismo que la pantalla.
select max(id) as audit_before_12 from public.audit_logs \gset
update public.plans set max_contacts = 500 where code = 'free';
select pg_temp.login_as(:'owner_b');
select public.import_contacts(:'org_b',
  '[{"row": 301, "first_name": "Parte Dos", "email": "parte.dos.991@example.com"},
    {"row": 302, "duplicate_of_row": 12, "duplicate_field": "email"},
    {"row": 303, "duplicate_of_row": 40, "duplicate_field": "otra cosa"}]'::jsonb,
  '99100000-0000-4000-8000-000000000012', false) as flagged \gset
select pg_temp.logout();
select is(array(select concat_ws(' ', e ->> 'status', e ->> 'field', e ->> 'of_row')
                from jsonb_array_elements(:'flagged'::jsonb -> 'rows') with ordinality as t(e, i) order by i),
  array['imported', 'duplicate_file email 12', 'duplicate_file 40'],
  '12.1 una fila marcada como duplicada de otra parte cuenta como duplicada del archivo (campo solo email o teléfono)');
select is(format('%s|%s|%s', :'flagged'::jsonb -> 'imported', :'flagged'::jsonb -> 'duplicates', :'flagged'::jsonb -> 'total_rows'),
  '1|2|3', '12.2 y entra en los conteos (1 importada, 2 duplicadas, 3 filas)');
select is((select changes from public.audit_logs
           where organization_id = :'org_b' and action = 'contacts_import' and id > :audit_before_12),
  '{"total_rows": 3, "imported": 1, "duplicates": 2, "invalid": 0}'::jsonb,
  '12.3 la bitácora de esa parte cuenta las duplicadas del archivo');
select is((select count(*)::int from public.contacts where organization_id = :'org_b' and email_normalized = 'parte.dos.991@example.com'),
  1, '12.4 solo se importa la fila con datos');

select * from finish();
rollback;
