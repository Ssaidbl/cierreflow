-- Contactos (docs/SECURITY.md §4 "contacts" y §6, pruebas 9, 12–15, 17–19, 31 y 32; sesión 4).
--   1. Aislamiento entre organizaciones (A/B, outsider, anon).
--   2. Permisos por rol: todos crean y editan; solo Owner y Admin borran (lógico), ven la papelera y restauran.
--   3. Duplicados por correo (sin importar mayúsculas) y por teléfono dentro de la misma organización.
--   4. Validación de datos en la base (E.164, correo, longitudes, catálogos).
--   5. Límite de contactos del plan, al crear y al restaurar.
--   6. Bitácora y eventos de uso.
begin;
\ir _fixtures.psql

select plan(89);

create function pg_temp.contact_id(p_first_name text) returns uuid language sql as $$
  select id from public.contacts where first_name = p_first_name
$$;
grant execute on function pg_temp.contact_id(text) to authenticated;

-- ── Preparación: cada quien crea contactos en su negocio ────────────────────
select pg_temp.login_as(:'member_a');
select lives_ok(format($$insert into public.contacts (organization_id, first_name, last_name, email, phone, source)
                         values (%L, 'Ana', 'Pérez', 'Ana.Perez@Example.com', '+525512345678', 'referral')$$, :'org_a'),
  'member_a crea un contacto en su negocio');
select pg_temp.login_as(:'admin_a');
insert into public.contacts (organization_id, first_name, email, owner_id)
values (:'org_a', 'Beto', 'beto@example.com', :'member_a');
select pg_temp.login_as(:'owner_b');
select lives_ok(format($$insert into public.contacts (organization_id, first_name, email, phone, notes)
                         values (%L, 'Carla', 'carla@example.com', '+525598765432', 'Nota privada de B')$$, :'org_b'),
  'owner_b crea un contacto en su negocio');
select pg_temp.logout();

select id as contact_ana from public.contacts where first_name = 'Ana' \gset
select id as contact_beto from public.contacts where first_name = 'Beto' \gset
select id as contact_carla from public.contacts where first_name = 'Carla' \gset

select results_eq(format($$select created_by, display_name, email_normalized, deleted_at, deleted_by
                           from public.contacts where id = %L$$, :'contact_ana'),
  format($$values (%L::uuid, 'Ana Pérez'::text, 'ana.perez@example.com'::text, null::timestamptz, null::uuid)$$, :'member_a'),
  'created_by, nombre completo y correo normalizado los pone la base');

-- ── 1. Aislamiento ──────────────────────────────────────────────────────────
-- Prueba 9: member_a no ve contactos de B; owner_b no ve los de A.
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.contacts where organization_id = :'org_b'), 0,
  'prueba 9: member_a ve 0 contactos de la Org B');
select is((select count(*)::int from public.contacts), 2, 'member_a ve solo los 2 contactos de la Org A');
select pg_temp.login_as(:'owner_b');
select is((select array_agg(first_name)::text from public.contacts), '{Carla}', 'owner_b ve solo los contactos de la Org B');
select pg_temp.login_as(:'outsider');
select is((select count(*)::int from public.contacts), 0, 'outsider ve 0 contactos');
select pg_temp.login_anon();
select throws_ok('select * from public.contacts', '42501', null, 'anon no tiene acceso a contacts');
select throws_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, 'Anon')$$, :'org_a'),
  '42501', null, 'anon no inserta contactos');

-- Prueba 12: member_a no inserta en la Org B.
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, 'Intruso')$$, :'org_b'),
  '42501', null, 'prueba 12: member_a no crea contactos en la Org B');
select pg_temp.login_as(:'outsider');
select throws_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, 'Intruso')$$, :'org_a'),
  '42501', null, 'outsider no crea contactos en la Org A');

-- Prueba 13: member_a no actualiza ni borra filas de la Org B (0 filas afectadas).
select pg_temp.login_as(:'member_a');
update public.contacts set first_name = 'Hackeada' where id = :'contact_carla';
select pg_temp.login_as(:'admin_a');
update public.contacts set deleted_at = now() where id = :'contact_carla';
select pg_temp.logout();
select results_eq(format($$select first_name, deleted_at from public.contacts where id = %L$$, :'contact_carla'),
  $$values ('Carla'::text, null::timestamptz)$$, 'prueba 13: el contacto de B no cambió ni se borró');

-- Prueba 14: organization_id no se puede cambiar (privilegio de columna y trigger).
select pg_temp.login_as(:'member_a');
select throws_ok(format($$update public.contacts set organization_id = %L where id = %L$$, :'org_b', :'contact_ana'),
  '42501', null, 'prueba 14: member_a no cambia el organization_id de un contacto');
select pg_temp.logout();
select throws_ok(format($$update public.contacts set organization_id = %L where id = %L$$, :'org_b', :'contact_ana'),
  '42501', null, 'prueba 14: ni siquiera el servidor cambia organization_id (trigger)');

-- Prueba 15: el responsable debe ser miembro de la MISMA organización (FK compuesta).
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.contacts (organization_id, first_name, owner_id) values (%L, 'Con dueño ajeno', %L)$$,
                        :'org_a', :'owner_b'),
  '23503', null, 'prueba 15: el responsable no puede ser de otra organización');
select throws_ok(format($$update public.contacts set owner_id = %L where id = %L$$, :'owner_b', :'contact_ana'),
  '23503', null, 'prueba 15: tampoco al editar');

-- Prueba 17: created_by no se puede fijar ni cambiar a mano.
select throws_ok(format($$insert into public.contacts (organization_id, first_name, created_by) values (%L, 'Suplantado', %L)$$,
                        :'org_a', :'admin_a'),
  '42501', null, 'prueba 17: no se puede insertar con created_by de otra persona');
select throws_ok(format($$update public.contacts set created_by = %L where id = %L$$, :'admin_a', :'contact_ana'),
  '42501', null, 'created_by no se puede cambiar');
select throws_ok(format($$update public.contacts set deleted_by = %L where id = %L$$, :'admin_a', :'contact_ana'),
  '42501', null, 'deleted_by no se escribe a mano');
select throws_ok(format($$insert into public.contacts (organization_id, first_name, deleted_at) values (%L, 'Ya borrado', now())$$, :'org_a'),
  '42501', null, 'no se puede crear un contacto ya borrado');

-- ── 2. Permisos por rol ─────────────────────────────────────────────────────
select lives_ok(format($$update public.contacts set company_name = 'Refaccionaria Demo', job_title = 'Compras' where id = %L$$, :'contact_beto'),
  'member_a edita un contacto creado por admin_a');
select is((select company_name from public.contacts where id = :'contact_beto'), 'Refaccionaria Demo', 'la edición se guardó');

-- Prueba 18: member_a no hace borrado lógico ni restaura.
select throws_ok(format($$update public.contacts set deleted_at = now() where id = %L$$, :'contact_ana'),
  '42501', null, 'prueba 18: member_a no puede borrar (lógicamente) un contacto');
select throws_ok(format($$update public.contacts set deleted_at = now() where id = %L$$, :'contact_beto'),
  '42501', null, 'prueba 18: ni uno creado por otra persona');
-- Prueba 19: nadie borra físicamente.
select throws_ok(format($$delete from public.contacts where id = %L$$, :'contact_ana'),
  '42501', null, 'prueba 19: member_a no borra físicamente');
select pg_temp.login_as(:'owner_a');
select throws_ok(format($$delete from public.contacts where id = %L$$, :'contact_ana'),
  '42501', null, 'prueba 19: owner_a tampoco borra físicamente');

-- admin_a borra (lógicamente).
select pg_temp.login_as(:'admin_a');
select lives_ok(format($$update public.contacts set deleted_at = '2000-01-01' where id = %L$$, :'contact_ana'),
  'prueba 18: admin_a borra un contacto (papelera)');
select pg_temp.logout();
select results_eq(format($$select deleted_by, deleted_at > now() - interval '1 minute' from public.contacts where id = %L$$, :'contact_ana'),
  format($$values (%L::uuid, true)$$, :'admin_a'),
  'deleted_by = quien borró y deleted_at = ahora (no la fecha enviada)');

-- member_a ya no lo ve ni puede tocarlo.
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.contacts where id = :'contact_ana'), 0, 'prueba 18: member_a no ve contactos borrados');
update public.contacts set deleted_at = null where id = :'contact_ana';
update public.contacts set first_name = 'Ana editada' where id = :'contact_ana';
select pg_temp.logout();
select results_eq(format($$select first_name, deleted_at is not null from public.contacts where id = %L$$, :'contact_ana'),
  $$values ('Ana'::text, true)$$, 'prueba 18: member_a no restaura ni edita un contacto borrado');

-- owner_a y admin_a ven la papelera; owner_a restaura.
select pg_temp.login_as(:'owner_a');
select is((select count(*)::int from public.contacts where deleted_at is not null), 1, 'owner_a ve la papelera');
select pg_temp.login_as(:'admin_a');
select is((select count(*)::int from public.contacts where deleted_at is not null), 1, 'admin_a ve la papelera');
select pg_temp.login_as(:'owner_a');
select lives_ok(format($$update public.contacts set deleted_at = null where id = %L$$, :'contact_ana'),
  'owner_a restaura el contacto');
select pg_temp.logout();
select results_eq(format($$select deleted_at, deleted_by from public.contacts where id = %L$$, :'contact_ana'),
  $$values (null::timestamptz, null::uuid)$$, 'al restaurar se limpian deleted_at y deleted_by');
select pg_temp.login_as(:'owner_a');
select lives_ok(format($$update public.contacts set deleted_at = now() where id = %L$$, :'contact_beto'),
  'owner_a también borra');
select lives_ok(format($$update public.contacts set deleted_at = null where id = %L$$, :'contact_beto'),
  'y admin/owner restauran lo que borró otra persona');
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.contacts where id = :'contact_ana'), 1, 'member_a vuelve a ver el contacto restaurado');

-- Un ex miembro pierde el acceso de inmediato.
select pg_temp.logout();
insert into public.contacts (organization_id, first_name, created_by) values (:'org_a', 'Del ex miembro', :'member_a');

-- ── 3. Duplicados (prueba 31) ───────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.contacts (organization_id, first_name, email) values (%L, 'Ana bis', 'ANA.PEREZ@example.com ')$$, :'org_a'),
  '23505', null, 'prueba 31: el mismo correo con otras mayúsculas y espacios falla en la misma organización');
select throws_ok(format($$insert into public.contacts (organization_id, first_name, phone) values (%L, 'Ana tel', '+525512345678')$$, :'org_a'),
  '23505', null, 'prueba 31: el mismo teléfono falla en la misma organización');
select throws_ok(format($$update public.contacts set email = 'ana.perez@example.com' where id = %L$$, :'contact_beto'),
  '23505', null, 'tampoco al editar otro contacto con un correo ya usado');
select lives_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, 'Sin datos 1'), (%L, 'Sin datos 2')$$, :'org_a', :'org_a'),
  'varios contactos sin correo ni teléfono no chocan');
select pg_temp.login_as(:'owner_b');
select lives_ok(format($$insert into public.contacts (organization_id, first_name, email, phone) values (%L, 'Ana en B', 'ana.perez@example.com', '+525512345678')$$, :'org_b'),
  'prueba 31: el mismo correo y teléfono en otra organización está permitido');
select pg_temp.login_as(:'admin_a');
update public.contacts set deleted_at = now() where id = :'contact_ana';
select pg_temp.login_as(:'member_a');
select lives_ok(format($$insert into public.contacts (organization_id, first_name, email, phone) values (%L, 'Ana nueva', 'ana.perez@example.com', '+525512345678')$$, :'org_a'),
  'prueba 31: un contacto borrado libera su correo y teléfono');
select pg_temp.login_as(:'admin_a');
select throws_ok(format($$update public.contacts set deleted_at = null where id = %L$$, :'contact_ana'),
  '23505', null, 'restaurar falla si mientras tanto se creó otro con los mismos datos');

-- ── 4. Validación en la base (prueba 32 y checks) ───────────────────────────
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.contacts (organization_id, first_name, phone) values (%L, 'Tel local', '5512345678')$$, :'org_a'),
  '23514', null, 'prueba 32: un teléfono que no está en E.164 es rechazado');
select throws_ok(format($$insert into public.contacts (organization_id, first_name, phone) values (%L, 'Tel espacios', '+52 55 1234 5678')$$, :'org_a'),
  '23514', null, 'prueba 32: E.164 sin espacios');
select throws_ok(format($$insert into public.contacts (organization_id, first_name, email) values (%L, 'Correo malo', 'no-es-correo')$$, :'org_a'),
  '23514', null, 'correo sin formato válido rechazado');
select throws_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, '   ')$$, :'org_a'),
  '23514', null, 'nombre vacío rechazado');
select throws_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, %L)$$, :'org_a', repeat('x', 101)),
  '23514', null, 'nombre de más de 100 caracteres rechazado');
select throws_ok(format($$insert into public.contacts (organization_id, first_name, source) values (%L, 'Origen raro', 'tiktok')$$, :'org_a'),
  '23514', null, 'origen fuera del catálogo rechazado');
select throws_ok(format($$insert into public.contacts (organization_id, first_name, notes) values (%L, 'Notas largas', %L)$$, :'org_a', repeat('x', 5001)),
  '23514', null, 'notas de más de 5000 caracteres rechazadas');

-- Búsqueda: search_text sin acentos ni mayúsculas, incluye correo, teléfono y empresa.
select is((select search_text from public.contacts where id = :'contact_beto'),
  'beto  beto@example.com  refaccionaria demo', 'search_text normaliza nombre, correo, teléfono y empresa');
select is((select count(*)::int from public.contacts where search_text like '%perez%' and deleted_at is null), 1,
  'buscar "perez" encuentra a "Ana Pérez" (sin acento)');

-- Si el responsable sale del negocio, el contacto queda sin responsable.
select pg_temp.logout();
select is((select owner_id from public.contacts where id = :'contact_beto'), :'member_a'::uuid, 'Beto tiene responsable');

-- ── 5. Límite de contactos del plan ─────────────────────────────────────────
update public.plans set max_contacts = (
  select count(*) from public.contacts where organization_id = :'org_a' and deleted_at is null
) + 1 where code = 'free';
select pg_temp.login_as(:'member_a');
select lives_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, 'El último que cabe')$$, :'org_a'),
  'se puede crear hasta el límite del plan');
select throws_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, 'Uno de más')$$, :'org_a'),
  'P0001', null, 'límite: no se crea un contacto más allá del plan');
select ok((select max_contacts from public.plans where code = 'free') is not null, 'el plan free tiene límite de contactos');
select pg_temp.login_as(:'admin_a');
select lives_ok(format($$update public.contacts set deleted_at = now() where id = %L$$, pg_temp.contact_id('El último que cabe')),
  'borrar libera un lugar');
select lives_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, 'Ocupa el lugar')$$, :'org_a'),
  'y se ocupa con uno nuevo');
select throws_ok(format($$update public.contacts set deleted_at = null where id = %L$$, pg_temp.contact_id('El último que cabe')),
  'P0001', null, 'límite: restaurar tampoco rebasa el plan');
select pg_temp.login_as(:'owner_b');
select lives_ok(format($$insert into public.contacts (organization_id, first_name) values (%L, 'B no se afecta')$$, :'org_b'),
  'el límite cuenta por organización');
select pg_temp.logout();
update public.plans set max_contacts = 500 where code = 'free';

-- ── 6. Bitácora y uso ───────────────────────────────────────────────────────
select is((select count(*)::int from public.usage_events where organization_id = :'org_a' and event_type = 'contact.created'),
  (select count(*)::int from public.contacts where organization_id = :'org_a'),
  'cada contacto creado registra un evento de uso');
select is((select array_agg(action order by id)::text from public.audit_logs
           where table_name = 'contacts' and record_id = :'contact_ana' and action in ('soft_delete', 'restore')),
  '{soft_delete,restore,soft_delete}', 'la bitácora distingue borrado y restauración');
select is((select actor_id from public.audit_logs where table_name = 'contacts' and record_id = :'contact_ana'
           and action = 'soft_delete' order by id limit 1), :'admin_a'::uuid, 'la bitácora registra quién borró');
select is((select count(*)::int from public.audit_logs where table_name = 'contacts' and changes ? 'notes'), 0,
  'las notas no se copian a la bitácora');
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.audit_logs where table_name = 'contacts'), 0, 'member_a no ve la bitácora');

-- ── Actividades del contacto (notas e historial) ────────────────────────────
select pg_temp.login_as(:'member_a');
select lives_ok(format($$insert into public.activities (organization_id, contact_id, type, body)
                         values (%L, %L, 'note', 'Pidió cotización de afinación')$$, :'org_a', :'contact_beto'),
  'member_a agrega una nota a un contacto');
select lives_ok(format($$insert into public.activities (organization_id, contact_id, type, body)
                         values (%L, %L, 'call', null)$$, :'org_a', :'contact_beto'),
  'una llamada puede registrarse sin texto');
select pg_temp.login_as(:'admin_a');
insert into public.activities (organization_id, contact_id, type, body) values (:'org_a', :'contact_beto', 'note', 'Nota de admin');
select pg_temp.login_as(:'owner_b');
insert into public.activities (organization_id, contact_id, type, body) values (:'org_b', :'contact_carla', 'note', 'Nota de B');
select pg_temp.logout();
select is((select created_by from public.activities where body = 'Pidió cotización de afinación'), :'member_a'::uuid,
  'la actividad registra a su autor');

select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.activities), 3, 'member_a ve solo las actividades de su negocio');
select throws_ok(format($$insert into public.activities (organization_id, contact_id, type, body) values (%L, %L, 'note', 'x')$$, :'org_b', :'contact_carla'),
  '42501', null, 'member_a no agrega actividades en la Org B');
select throws_ok(format($$insert into public.activities (organization_id, contact_id, type, body) values (%L, %L, 'note', 'x')$$, :'org_a', :'contact_carla'),
  '42501', null, 'member_a no cuelga una actividad de A en un contacto de B (RLS)');
select pg_temp.logout();
select throws_ok(format($$insert into public.activities (organization_id, contact_id, type, body) values (%L, %L, 'note', 'x')$$, :'org_a', :'contact_carla'),
  '23503', null, 'prueba 15: ni sin RLS: la FK compuesta impide que una actividad de A apunte a un contacto de B');
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.activities (organization_id, contact_id, type, body) values (%L, %L, 'stage_change', 'x')$$, :'org_a', :'contact_beto'),
  '42501', null, 'stage_change no se crea a mano');
select throws_ok(format($$insert into public.activities (organization_id, contact_id, type, body) values (%L, %L, 'note', '  ')$$, :'org_a', :'contact_beto'),
  '23514', null, 'una nota vacía es rechazada');
select throws_ok(format($$update public.activities set contact_id = %L where body = 'Pidió cotización de afinación'$$, :'contact_ana'),
  '42501', null, 'una actividad no se mueve a otro contacto');

-- Solo el autor edita; borran el autor, Owner o Admin.
update public.activities set body = 'Editada por member' where body = 'Nota de admin';
select lives_ok($$update public.activities set body = 'Pidió cotización de afinación y frenos' where body = 'Pidió cotización de afinación'$$,
  'el autor edita su nota');
delete from public.activities where body = 'Nota de admin';
select pg_temp.logout();
select is((select count(*)::int from public.activities where body = 'Nota de admin'), 1,
  'member_a no edita ni borra la nota de admin_a');
select pg_temp.login_as(:'admin_a');
update public.activities set body = 'Editada por admin' where body like 'Pidió cotización%';
delete from public.activities where type = 'call';
select pg_temp.logout();
select is((select body from public.activities where created_by = :'member_a' and type = 'note'), 'Pidió cotización de afinación y frenos',
  'admin_a no edita la nota de otra persona');
select is((select count(*)::int from public.activities where type = 'call'), 0, 'admin_a borra la actividad de member_a');

-- Las actividades de un contacto borrado solo las ven Owner y Admin, y nadie agrega nuevas.
select pg_temp.login_as(:'owner_a');
update public.contacts set deleted_at = now() where id = :'contact_beto';
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.activities where contact_id = :'contact_beto'), 0,
  'member_a no ve las notas de un contacto en la papelera');
select throws_ok(format($$insert into public.activities (organization_id, contact_id, type, body) values (%L, %L, 'note', 'x')$$, :'org_a', :'contact_beto'),
  '42501', null, 'member_a no agrega notas a un contacto en la papelera');
select pg_temp.login_as(:'admin_a');
select is((select count(*)::int from public.activities where contact_id = :'contact_beto'), 2,
  'admin_a sí ve las notas del contacto en la papelera');
select pg_temp.login_as(:'owner_a');
update public.contacts set deleted_at = null where id = :'contact_beto';

-- Si el responsable sale del negocio: el contacto queda sin responsable y él pierde el acceso.
select pg_temp.logout();
delete from public.organization_members where organization_id = :'org_a' and user_id = :'member_a';
select is((select owner_id from public.contacts where id = :'contact_beto'), null::uuid,
  'el contacto queda sin responsable cuando este sale del negocio');
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.contacts), 0, 'un ex miembro ya no ve los contactos');
select is((select count(*)::int from public.activities), 0, 'ni las actividades');
update public.contacts set first_name = 'Hackeado' where first_name = 'Del ex miembro';
select pg_temp.logout();
select is((select count(*)::int from public.contacts where first_name = 'Del ex miembro'), 1, 'ni edita lo que creó');

-- Borrar la cuenta del autor no rompe nada.
select lives_ok(format($$delete from auth.users where id = %L$$, :'member_a'), 'se puede borrar la cuenta de quien creó contactos y notas');
select is((select created_by from public.contacts where first_name = 'Del ex miembro'), null::uuid, 'el contacto queda sin autor');

select * from finish();
rollback;
