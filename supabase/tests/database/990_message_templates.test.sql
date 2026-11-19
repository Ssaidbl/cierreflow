-- Plantillas de mensaje, giro del negocio y WhatsApp por enlace (preparación del piloto, 2026-11-18).
-- Diseño §1.1 a §1.5:
--   - business_sectors y sector_message_templates: catálogo global de giros, con sus etapas abiertas y 5 plantillas
--     sugeridas por giro. Solo lectura para authenticated (se cambia con migraciones); anon no ve nada.
--   - organizations.sector: giro del negocio ('general' por defecto); lo cambian Owner y Admin.
--   - message_templates: plantillas del negocio. Todos los miembros las ven y las usan; solo Owner y Admin las
--     crean, editan y borran; nombre único sin importar mayúsculas; máximo 50 por negocio. La bitácora guarda el
--     nombre, nunca el texto. create_organization copia las 5 del giro.
--   - activities: el mensaje de WhatsApp abierto con un enlace wa.me queda como tipo whatsapp con
--     metadata {"via": "wa_link", "template_name"?}. Ninguna otra actividad (salvo stage_change) lleva metadata.
--   - lead_list y task_list: teléfono y nombre del contacto, al final, para armar el enlace.
-- El texto de las plantillas del catálogo puede cambiar: aquí solo se revisan giros, claves, nombres y conteos.
begin;
\ir _fixtures.psql

select plan(129);

-- ── 1. Estructura y catálogo de giros ───────────────────────────────────────
select has_table('public', 'business_sectors', '1.1 existe public.business_sectors');
select has_table('public', 'sector_message_templates', '1.2 existe public.sector_message_templates');
select has_table('public', 'message_templates', '1.3 existe public.message_templates');
select is(
  (select array_agg(c.relname::text order by c.relname::text collate "C") from pg_class c
   where c.oid in ('public.business_sectors'::regclass, 'public.sector_message_templates'::regclass,
                   'public.message_templates'::regclass)
     and c.relrowsecurity),
  array['business_sectors', 'message_templates', 'sector_message_templates'],
  '1.4 las tres tablas tienen RLS');
select policies_are('public', 'business_sectors', array['business_sectors_select'],
  '1.5 business_sectors solo tiene política de lectura');
select policies_are('public', 'sector_message_templates', array['sector_message_templates_select'],
  '1.6 sector_message_templates solo tiene política de lectura');
select policies_are('public', 'message_templates', array[
  'message_templates_select', 'message_templates_insert', 'message_templates_update', 'message_templates_delete'],
  '1.7 message_templates tiene una política por operación');
select columns_are('public', 'message_templates', array[
  'id', 'organization_id', 'name', 'body', 'template_key', 'source_sector', 'sort_order', 'created_by', 'created_at',
  'updated_at'],
  '1.8 message_templates tiene exactamente las columnas del diseño');
select is(
  (select count(*)::int from pg_indexes where schemaname = 'public' and indexname in (
     'organizations_sector_idx', 'message_templates_org_name_key', 'message_templates_org_sector_key_key',
     'message_templates_created_by_idx', 'message_templates_source_sector_idx')),
  5, '1.9 existen los índices del diseño (giro del negocio, nombre único, giro+clave única, autor y giro de origen)');

select results_eq(
  $$ select code, stages from public.business_sectors order by code collate "C" $$,
  $$ values
       ('aesthetic_clinic'::text,
        array['Nuevo', 'Valoración agendada', 'Valoración realizada', 'Cotización enviada', 'Tratamiento agendado']::text[]),
       ('agency', array['Nuevo', 'Reunión inicial', 'Propuesta enviada', 'Negociación']),
       ('auto_repair', array['Nuevo', 'Diagnóstico', 'Cotización enviada', 'Autorizado', 'En reparación']),
       ('barbershop', array['Nuevo', 'Cita agendada', 'Cita confirmada']),
       ('general', array['Nuevo', 'Contactado', 'Cotización enviada', 'Negociación']),
       ('gym', array['Nuevo', 'Clase de prueba agendada', 'Clase de prueba tomada', 'Plan ofrecido']) $$,
  '1.10 el catálogo tiene exactamente los 6 giros, cada uno con sus etapas abiertas en orden (sin Ganado ni Perdido)');
select results_eq(
  $$ select code, name from public.business_sectors order by code collate "C" $$,
  $$ values ('aesthetic_clinic'::text, 'Clínica estética'::text), ('agency', 'Agencia'),
            ('auto_repair', 'Taller automotriz'), ('barbershop', 'Barbería'), ('general', 'Servicios en general'),
            ('gym', 'Gimnasio') $$,
  '1.11 cada giro tiene el nombre que ve la persona');
select results_eq(
  $$ select s.code, array_agg(t.template_key order by t.template_key collate "C")
     from public.business_sectors s
     left join public.sector_message_templates t on t.sector_code = s.code
     group by s.code
     order by s.code collate "C" $$,
  $$ select code, array['appointment_reminder', 'first_contact', 'quote_follow_up', 'reactivation', 'thanks']::text[]
     from unnest(array['aesthetic_clinic', 'agency', 'auto_repair', 'barbershop', 'general', 'gym']) as code $$,
  '1.12 cada giro tiene exactamente 5 plantillas, una por clave');
-- El recordatorio y el seguimiento se nombran según el giro ("Recordatorio de clase", "Seguimiento de propuesta").
select is(
  (select count(*)::int from public.sector_message_templates
   where (template_key, name) in (values ('first_contact', 'Primer contacto'),
                                         ('reactivation', 'Reactivar cliente'),
                                         ('thanks', 'Agradecimiento'))
      or (template_key = 'appointment_reminder' and name like 'Recordatorio de %')
      or (template_key = 'quote_follow_up' and name like 'Seguimiento de %')),
  30, '1.13 las 30 plantillas usan los nombres del diseño ("Recordatorio de …" y "Seguimiento de …" según el giro)');
select results_eq(
  $$ select template_key, name from public.sector_message_templates where sector_code = 'general'
     order by template_key collate "C" $$,
  $$ values ('appointment_reminder'::text, 'Recordatorio de cita'::text), ('first_contact', 'Primer contacto'),
            ('quote_follow_up', 'Seguimiento de cotización'), ('reactivation', 'Reactivar cliente'),
            ('thanks', 'Agradecimiento') $$,
  '1.14 en "general" son exactamente los nombres del diseño');
select is(
  (select coalesce(array_agg(distinct v.m[1]), '{}') from public.sector_message_templates t
   cross join lateral regexp_matches(t.body, '\{([^{}]*)\}', 'g') as v(m)
   where v.m[1] not in ('nombre', 'negocio', 'servicio', 'monto', 'responsable')),
  '{}'::text[], '1.15 los textos solo usan las variables {nombre}, {negocio}, {servicio}, {monto} y {responsable}');

select is(
  (select count(*)::int
   from unnest(array['public.business_sectors', 'public.sector_message_templates', 'public.message_templates',
                     'public.contact_imports']) as t(tbl)
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(name)
   where case when p.name in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
              then has_any_column_privilege('anon', t.tbl, p.name)
              else has_table_privilege('anon', t.tbl, p.name) end),
  0, '1.16 anon no tiene ningún privilegio sobre las 4 tablas nuevas (ni por columna)');
select is(
  (select array_agg(t.tbl || ' ' || p.name order by t.tbl collate "C", p.name collate "C")
   from unnest(array['public.business_sectors', 'public.sector_message_templates']) as t(tbl)
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(name)
   where case when p.name in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
              then has_any_column_privilege('authenticated', t.tbl, p.name)
              else has_table_privilege('authenticated', t.tbl, p.name) end),
  array['public.business_sectors SELECT', 'public.sector_message_templates SELECT'],
  '1.17 authenticated solo puede leer los dos catálogos');

select pg_temp.login_as(:'outsider');
select is(
  (select format('%s giros, %s plantillas', (select count(*) from public.business_sectors),
                 (select count(*) from public.sector_message_templates))),
  '6 giros, 30 plantillas', '1.18 una cuenta sin negocio ve el catálogo (lo necesita para crear su negocio)');

select pg_temp.login_as(:'owner_a');
select throws_ok(
  $$ insert into public.business_sectors (code, name, description, stages, sort_order)
     values ('giro_falso', 'Giro falso', 'Prueba', array['Nuevo'], 99) $$,
  '42501', null, '1.19 ni el owner puede agregar giros al catálogo');
select throws_ok($$ update public.business_sectors set stages = array['Nuevo'] where code = 'general' $$,
  '42501', null, '1.20 ni cambiarlos');
select throws_ok($$ delete from public.business_sectors where code = 'general' $$,
  '42501', null, '1.21 ni borrarlos');
select throws_ok(
  $$ insert into public.sector_message_templates (sector_code, template_key, name, body, sort_order)
     values ('gym', 'thanks', 'Otra plantilla', 'Texto de prueba', 9) $$,
  '42501', null, '1.22 ni agregar plantillas al catálogo');
select throws_ok($$ update public.sector_message_templates set body = 'Texto cambiado' where sector_code = 'general' $$,
  '42501', null, '1.23 ni cambiarlas');
select throws_ok($$ delete from public.sector_message_templates where sector_code = 'general' $$,
  '42501', null, '1.24 ni borrarlas');
select pg_temp.logout();

-- ── 2. Giro del negocio (organizations.sector) ──────────────────────────────
select has_column('public', 'organizations', 'sector', '2.1 organizations tiene la columna sector');
select col_not_null('public', 'organizations', 'sector', '2.2 el giro es obligatorio');
select fk_ok('public', 'organizations', 'sector', 'public', 'business_sectors', 'code',
  '2.3 el giro apunta al catálogo de giros');
select is(
  (select array_agg(sector order by name) from public.organizations where id in (:'org_a', :'org_b')),
  array['general', 'general'], '2.4 los negocios creados sin giro quedan en "general"');
with i as (insert into public.organizations (name) values ('Negocio sin giro') returning sector)
select is((select sector from i), 'general', '2.5 el valor por defecto de la columna es "general"');

select pg_temp.login_as(:'owner_a');
select throws_ok(format('update public.organizations set sector = %L where id = %L', 'no_existe', :'org_a'),
  '23503', null, '2.6 un giro que no está en el catálogo no se acepta');
with u as (update public.organizations set sector = 'auto_repair' where id = :'org_a' returning 1)
select is(count(*)::int, 1, '2.7 el owner cambia el giro de su negocio') from u;
select pg_temp.login_as(:'admin_a');
with u as (update public.organizations set sector = 'barbershop' where id = :'org_a' returning 1)
select is(count(*)::int, 1, '2.8 el admin también') from u;
select pg_temp.login_as(:'member_a');
with u as (update public.organizations set sector = 'gym' where id = :'org_a' returning 1)
select is(count(*)::int, 0, '2.9 un member no lo cambia (0 filas)') from u;
select pg_temp.login_as(:'owner_b');
with u as (update public.organizations set sector = 'gym' where id = :'org_a' returning 1)
select is(count(*)::int, 0, '2.10 el owner de otro negocio tampoco (0 filas)') from u;
select pg_temp.logout();
select is((select sector from public.organizations where id = :'org_a'), 'barbershop',
  '2.11 Org A queda con el último giro que guardó un owner o un admin');
select ok(
  (select array_agg(name order by position) from public.pipeline_stages where pipeline_id = :'pipeline_a')
    = array['Nuevo', 'Contactado', 'Cotización enviada', 'Negociación', 'Ganado', 'Perdido']
  and (select count(*) from public.message_templates where organization_id = :'org_a') = 5,
  '2.12 cambiar el giro no cambia el embudo ni las plantillas (eso lo hace apply_sector_template)');

-- ── 3. message_templates: quién las ve ──────────────────────────────────────
-- Org A y Org B se crearon con create_organization: 5 plantillas cada uno.
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.message_templates where organization_id = :'org_a'), 5,
  '3.1 un member ve las 5 plantillas de su negocio (las usa para escribir por WhatsApp)');
select is((select count(*)::int from public.message_templates where organization_id <> :'org_a'), 0,
  '3.2 y ninguna de otro negocio');
select pg_temp.login_as(:'owner_b');
select results_eq(
  'select organization_id, count(*)::int from public.message_templates group by organization_id',
  format('values (%L::uuid, 5)', :'org_b'),
  '3.3 el owner de Org B solo ve las 5 de su negocio, ninguna de Org A');
select pg_temp.login_as(:'outsider');
select is((select count(*)::int from public.message_templates), 0, '3.4 una cuenta sin negocio no ve ninguna');
select pg_temp.login_anon();
select throws_ok('select count(*) from public.message_templates', '42501', null, '3.5 anon no puede leerlas');
select pg_temp.logout();

-- ── 4. message_templates: quién las crea, edita y borra ─────────────────────
select pg_temp.login_as(:'owner_a');
select lives_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', 'Horario de atención', 'Hola {nombre}, abrimos de lunes a viernes. Saludos de {negocio}.'),
  '4.1 el owner crea una plantilla');
select is(
  (select format('%s|%s|%s', created_by, coalesce(template_key, 'sin clave'), sort_order)
   from public.message_templates where organization_id = :'org_a' and name = 'Horario de atención'),
  format('%s|sin clave|100', :'owner_a'),
  '4.2 queda a su nombre (created_by), sin clave de giro y con sort_order 100');
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body, created_by) values (%L, %L, %L, %L)',
         :'org_a', 'A nombre de otro', 'Texto de prueba', :'admin_a'),
  '42501', null, '4.3 no puede crearla a nombre de otra persona');
select pg_temp.login_as(:'admin_a');
select lives_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', 'Ubicación del negocio', 'Hola {nombre}, te compartimos cómo llegar.'),
  '4.4 el admin crea una plantilla');
select is(
  (select created_by from public.message_templates where organization_id = :'org_a' and name = 'Ubicación del negocio'),
  :'admin_a'::uuid, '4.5 queda a nombre del admin');
select pg_temp.login_as(:'member_a');
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', 'Plantilla del member', 'Texto de prueba'),
  '42501', null, '4.6 un member no crea plantillas');
select pg_temp.login_as(:'owner_b');
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', 'Plantilla ajena', 'Texto de prueba'),
  '42501', null, '4.7 el owner de otro negocio no crea plantillas en Org A');

select pg_temp.login_as(:'owner_a');
with u as (
  update public.message_templates
  set name = 'Horario de atención (L-V)', body = 'Hola {nombre}, abrimos de lunes a viernes de 9 a 18 h.', sort_order = 5
  where organization_id = :'org_a' and name = 'Horario de atención'
  returning 1)
select is(count(*)::int, 1, '4.8 el owner edita nombre, texto y orden') from u;
select pg_temp.login_as(:'admin_a');
with u as (
  update public.message_templates set body = 'Gracias por tu preferencia, {nombre}. Te esperamos con jitomate.'
  where organization_id = :'org_a' and template_key = 'thanks'
  returning 1)
select is(count(*)::int, 1, '4.9 el admin edita una plantilla que vino del giro') from u;
select pg_temp.login_as(:'member_a');
with u as (update public.message_templates set body = 'Cambio del member' where organization_id = :'org_a' returning 1)
select is(count(*)::int, 0, '4.10 un member no edita plantillas (0 filas)') from u;
select pg_temp.login_as(:'owner_b');
with u as (update public.message_templates set body = 'Cambio ajeno' where organization_id = :'org_a' returning 1)
select is(count(*)::int, 0, '4.11 el owner de otro negocio tampoco (0 filas)') from u;

select pg_temp.login_as(:'owner_a');
select throws_ok(
  format('update public.message_templates set organization_id = %L where organization_id = %L', :'org_b', :'org_a'),
  '42501', null, '4.12 nadie cambia el negocio de una plantilla');
select throws_ok(
  format('update public.message_templates set template_key = null where organization_id = %L and template_key = %L',
         :'org_a', 'first_contact'),
  '42501', null, '4.13 ni su clave de giro');
select throws_ok(
  format('update public.message_templates set created_by = %L where organization_id = %L and name = %L',
         :'admin_a', :'org_a', 'Horario de atención (L-V)'),
  '42501', null, '4.14 ni quién la creó');
select pg_temp.logout();
-- Aun con todos los privilegios (llave secreta), el trigger lo impide.
select throws_ok(
  format('update public.message_templates set organization_id = %L where organization_id = %L and name = %L',
         :'org_b', :'org_a', 'Horario de atención (L-V)'),
  '42501', 'El campo organization_id no se puede modificar.', '4.15 el trigger impide cambiar el negocio');
select throws_ok(
  format('update public.message_templates set template_key = null where organization_id = %L and template_key = %L',
         :'org_a', 'first_contact'),
  '42501', 'El campo template_key no se puede modificar.', '4.16 la clave de giro');
select throws_ok(
  format('update public.message_templates set created_by = %L where organization_id = %L and name = %L',
         :'admin_a', :'org_a', 'Horario de atención (L-V)'),
  '42501', 'El campo created_by no se puede modificar.', '4.17 y el autor');

select pg_temp.login_as(:'member_a');
with d as (delete from public.message_templates where organization_id = :'org_a' returning 1)
select is(count(*)::int, 0, '4.18 un member no borra plantillas (0 filas)') from d;
select pg_temp.login_as(:'owner_b');
with d as (delete from public.message_templates where organization_id = :'org_a' returning 1)
select is(count(*)::int, 0, '4.19 el owner de otro negocio tampoco (0 filas)') from d;
select pg_temp.login_as(:'owner_a');
with d as (delete from public.message_templates
           where organization_id = :'org_a' and name = 'Ubicación del negocio' returning 1)
select is(count(*)::int, 1, '4.20 el owner borra una plantilla (aunque la haya creado el admin)') from d;
select pg_temp.login_as(:'admin_a');
with d as (delete from public.message_templates
           where organization_id = :'org_a' and template_key = 'reactivation' returning 1)
select is(count(*)::int, 1, '4.21 el admin borra una plantilla que vino del giro') from d;
select pg_temp.logout();
select is(
  (select format('Org A: %s, Org B: %s',
     (select count(*) from public.message_templates where organization_id = :'org_a'),
     (select count(*) from public.message_templates where organization_id = :'org_b'))),
  'Org A: 5, Org B: 5', '4.22 Org A queda con 5 (5 + 2 creadas - 2 borradas) y Org B no cambió');

-- ── 5. message_templates: reglas de los datos ───────────────────────────────
select pg_temp.login_as(:'owner_a');
select lives_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', 'Lista de precios', 'Hola {nombre}, te comparto la lista de precios.'),
  '5.1 el owner crea "Lista de precios"');
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', 'LISTA DE PRECIOS', 'Otro texto'),
  '23505', null, '5.2 el nombre no se repite en el mismo negocio, sin importar mayúsculas');
select throws_ok(
  format('update public.message_templates set name = %L where organization_id = %L and name = %L',
         'lista de precios', :'org_a', 'Horario de atención (L-V)'),
  '23505', null, '5.3 tampoco al renombrar otra');
select pg_temp.login_as(:'owner_b');
select lives_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_b', 'Lista de precios', 'Hola {nombre}, estos son nuestros precios.'),
  '5.4 otro negocio sí puede usar el mismo nombre');
select pg_temp.login_as(:'owner_a');
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', '', 'Texto de prueba'),
  '23514', null, '5.5 el nombre no puede ir vacío');
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', '   ', 'Texto de prueba'),
  '23514', null, '5.6 ni solo con espacios');
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', '  Con espacios  ', 'Texto de prueba'),
  '23514', null, '5.7 ni con espacios al inicio o al final');
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', repeat('n', 61), 'Texto de prueba'),
  '23514', null, '5.8 ni con más de 60 caracteres');
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', 'Sin texto', ''),
  '23514', null, '5.9 el texto no puede ir vacío');
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', 'Solo espacios', '    '),
  '23514', null, '5.10 ni solo con espacios');
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', 'Texto largo', repeat('x', 1001)),
  '23514', null, '5.11 ni con más de 1,000 caracteres');
select lives_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', repeat('n', 60), repeat('x', 1000)),
  '5.12 60 caracteres de nombre y 1,000 de texto sí caben');
select throws_ok(
  format('update public.message_templates set body = %L where organization_id = %L and name = %L',
         '   ', :'org_a', 'Lista de precios'),
  '23514', null, '5.13 al editar también se valida el texto');
select pg_temp.logout();
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body, template_key, source_sector, created_by)
          values (%L, %L, %L, %L, %L, %L)',
         :'org_a', 'Otro primer contacto', 'Hola {nombre}.', 'first_contact', 'general', :'owner_a'),
  '23505', null, '5.14 un negocio no tiene dos plantillas con la misma clave del mismo giro');

-- ── 6. Bitácora: el nombre sí, el texto no ──────────────────────────────────
select pg_temp.login_as(:'owner_a');
insert into public.message_templates (organization_id, name, body)
values (:'org_a', 'Aviso de horario', 'Hola {nombre}, mañana abrimos tarde por el inventario de zanahoria.');
select id as tpl_audit from public.message_templates where organization_id = :'org_a' and name = 'Aviso de horario' \gset
update public.message_templates
set name = 'Aviso de horario nuevo', body = 'Hola {nombre}, mañana abrimos a las 11 por la entrega de berenjena.'
where id = :'tpl_audit';
delete from public.message_templates where id = :'tpl_audit';
select pg_temp.logout();

select results_eq(
  format($$ select action, subject_label, actor_id from public.audit_logs
            where table_name = 'message_templates' and record_id = %L order by id $$, :'tpl_audit'),
  format($$ values ('insert'::text, 'Aviso de horario'::text, %L::uuid),
                   ('update', 'Aviso de horario nuevo', %L::uuid),
                   ('delete', 'Aviso de horario nuevo', %L::uuid) $$, :'owner_a', :'owner_a', :'owner_a'),
  '6.1 crear, editar y borrar una plantilla queda en la bitácora, con su nombre como asunto y quién lo hizo');
select is(
  (select count(*)::int from public.audit_logs
   where table_name = 'message_templates' and record_id = :'tpl_audit' and changes -> 'body' = 'true'::jsonb),
  3, '6.2 en las 3 entradas el texto aparece solo como true');
select is(
  (select changes -> 'name' ->> 1 from public.audit_logs
   where table_name = 'message_templates' and record_id = :'tpl_audit' and action = 'insert'),
  'Aviso de horario', '6.3 el nombre sí se guarda');
select is(
  (select changes from public.audit_logs
   where table_name = 'message_templates' and record_id = :'tpl_audit' and action = 'update'),
  jsonb_build_object('name', jsonb_build_array('Aviso de horario', 'Aviso de horario nuevo'), 'body', true),
  '6.4 al editar: el nombre anterior y el nuevo; del texto, solo que cambió');
select is(
  (select count(*)::int from public.audit_logs
   where table_name = 'message_templates' and changes ? 'body' and changes -> 'body' <> 'true'::jsonb),
  0, '6.5 ninguna entrada de plantillas guarda el texto (tampoco las que creó create_organization)');
select is(
  (select count(*)::int from public.audit_logs
   where table_name = 'message_templates' and changes::text ~* '(zanahoria|berenjena|jitomate)'),
  0, '6.6 ninguna palabra de los textos escritos aparece en la bitácora');

-- ── 7. Máximo 50 plantillas por negocio ─────────────────────────────────────
select pg_temp.login_as(:'owner_a');
select lives_ok(
  format($$ insert into public.message_templates (organization_id, name, body)
            select %L, 'Plantilla de relleno ' || g, 'Texto de relleno ' || g
            from generate_series(1, 49 - (select count(*)::int from public.message_templates
                                          where organization_id = %L)) as g $$,
         :'org_a', :'org_a'),
  '7.1 el negocio llega a 49 plantillas');
select throws_ok(
  format($$ insert into public.message_templates (organization_id, name, body)
            values (%L, 'Relleno extra 1', 'Texto de relleno'), (%L, 'Relleno extra 2', 'Texto de relleno') $$,
         :'org_a', :'org_a'),
  'P0001', 'Puedes tener hasta 50 plantillas de mensaje.',
  '7.2 una sola instrucción que pasaría de 50 se rechaza completa');
select lives_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', 'Plantilla número 50', 'Texto de relleno'),
  '7.3 la número 50 sí entra');
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', 'Plantilla número 51', 'Texto de relleno'),
  'P0001', 'Puedes tener hasta 50 plantillas de mensaje.',
  '7.4 la 51 no: "Puedes tener hasta 50 plantillas de mensaje."');
select is((select count(*)::int from public.message_templates where organization_id = :'org_a'), 50,
  '7.5 Org A se queda con 50');
select pg_temp.logout();
select throws_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', 'Plantilla con la llave secreta', 'Texto de relleno'),
  'P0001', 'Puedes tener hasta 50 plantillas de mensaje.', '7.6 el límite aplica también con la llave secreta');
select pg_temp.login_as(:'owner_b');
select lives_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_b', 'Plantilla número 51', 'Texto de relleno'),
  '7.7 el límite es por negocio: Org B sigue pudiendo crear');
select pg_temp.login_as(:'owner_a');
delete from public.message_templates where organization_id = :'org_a' and name = 'Plantilla de relleno 1';
select lives_ok(
  format('insert into public.message_templates (organization_id, name, body) values (%L, %L, %L)',
         :'org_a', 'Plantilla número 51', 'Texto de relleno'),
  '7.8 al borrar una, se puede crear otra');
select pg_temp.logout();

-- ── 8. create_organization precarga las plantillas del giro ─────────────────
select pg_temp.login_as(:'outsider');
select public.create_organization('Org C') as org_c \gset
select is((select sector from public.organizations where id = :'org_c'), 'general',
  '8.1 sin giro, el negocio nuevo queda en "general"');
select results_eq(
  format('select template_key from public.message_templates where organization_id = %L order by template_key collate "C"',
         :'org_c'),
  $$ values ('appointment_reminder'::text), ('first_contact'), ('quote_follow_up'), ('reactivation'), ('thanks') $$,
  '8.2 trae las 5 plantillas del giro, una por clave, y quien lo creó las ve');
select is(
  (select count(*)::int from public.message_templates where organization_id = :'org_c' and created_by = :'outsider'),
  5, '8.3 a nombre de quien creó el negocio');
select is(
  (select count(*)::int from public.message_templates m
   join public.sector_message_templates s
     on s.sector_code = 'general' and s.template_key = m.template_key
    and s.name = m.name and s.body = m.body and s.sort_order = m.sort_order
   where m.organization_id = :'org_c'),
  5, '8.4 son copia de las del giro "general" (nombre, texto y orden)');
select is(
  (select array_agg(name || ' (' || stage_type || ')' order by position) from public.pipeline_stages
   where organization_id = :'org_c'),
  array['Nuevo (open)', 'Contactado (open)', 'Cotización enviada (open)', 'Negociación (open)', 'Ganado (won)',
        'Perdido (lost)'],
  '8.5 y el embudo es el de siempre');
select pg_temp.logout();

-- ── 9. Actividad "Mensaje de WhatsApp" ──────────────────────────────────────
select pg_temp.login_as(:'member_a');
insert into public.contacts (organization_id, first_name, last_name, phone)
values (:'org_a', 'Paola', 'Prueba', '+525512345678');
select id as contact_wa from public.contacts where organization_id = :'org_a' and phone = '+525512345678' \gset
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value)
values (:'org_a', :'contact_wa', :'pipeline_a', :'stage_a_new', 'Afinación mayor', 1500);
select id as lead_wa from public.leads where organization_id = :'org_a' and title = 'Afinación mayor' \gset

select lives_ok(
  format($$ insert into public.activities (organization_id, contact_id, type, body, metadata)
            values (%L, %L, 'whatsapp', 'Hola Paola, ¿cómo estás?', '{"via": "wa_link"}') $$,
         :'org_a', :'contact_wa'),
  '9.1 un member registra un mensaje de WhatsApp enviado con el enlace');
select lives_ok(
  format($$ insert into public.activities (organization_id, contact_id, type, body, metadata)
            values (%L, %L, 'whatsapp', 'Hola Paola, te escribimos de Org A.',
                    '{"via": "wa_link", "template_name": "Primer contacto"}') $$,
         :'org_a', :'contact_wa'),
  '9.2 con el nombre de la plantilla que usó');
select lives_ok(
  format($$ insert into public.activities (organization_id, lead_id, type, body, metadata)
            values (%L, %L, 'whatsapp', 'Hola Paola, ¿pudiste revisar la cotización?',
                    '{"via": "wa_link", "template_name": "Seguimiento de cotización"}') $$,
         :'org_a', :'lead_wa'),
  '9.3 también en una oportunidad');
select is(
  (select count(*)::int from public.activities
   where organization_id = :'org_a' and type = 'whatsapp' and metadata ->> 'via' = 'wa_link'
     and created_by = :'member_a' and (contact_id = :'contact_wa' or lead_id = :'lead_wa')),
  3, '9.4 quedan las 3, a nombre de quien dijo que lo envió');
select lives_ok(
  format($$ insert into public.activities (organization_id, contact_id, type, body, metadata)
            values (%L, %L, 'whatsapp', 'Texto de prueba', %L) $$,
         :'org_a', :'contact_wa', jsonb_build_object('via', 'wa_link', 'template_name', repeat('p', 60))::text),
  '9.5 el nombre de la plantilla puede tener 60 caracteres');
select lives_ok(
  format($$ insert into public.activities (organization_id, contact_id, type, body)
            values (%L, %L, 'whatsapp', 'Le escribí desde mi celular') $$,
         :'org_a', :'contact_wa'),
  '9.6 el registro manual de WhatsApp (sin metadata) sigue funcionando');
select is(
  (select metadata from public.activities where contact_id = :'contact_wa' and body = 'Le escribí desde mi celular'),
  '{}'::jsonb, '9.7 y queda con metadata vacía');

select throws_ok(
  format($$ insert into public.activities (organization_id, contact_id, type, body, metadata)
            values (%L, %L, 'note', 'Nota con metadata', '{"via": "wa_link"}') $$, :'org_a', :'contact_wa'),
  '23514', null, '9.8 una nota no lleva metadata');
select throws_ok(
  format($$ insert into public.activities (organization_id, contact_id, type, body, metadata)
            values (%L, %L, 'call', 'Llamada', '{"duration": 5}') $$, :'org_a', :'contact_wa'),
  '23514', null, '9.9 ni una llamada');
select throws_ok(
  format($$ insert into public.activities (organization_id, contact_id, type, body, metadata)
            values (%L, %L, 'whatsapp', 'Texto de prueba', '{"via": "api"}') $$, :'org_a', :'contact_wa'),
  '23514', null, '9.10 WhatsApp solo por enlace: otro "via" no se acepta');
-- Un CHECK que da NULL deja pasar la fila: sin "via" (o con "via" nulo), `metadata ->> 'via' = 'wa_link'` es NULL,
-- así que el check tiene que compararlo de forma que nunca dé NULL (p. ej. `metadata -> 'via' = '"wa_link"'`
-- dentro de coalesce, o `coalesce(metadata ->> 'via', '') = 'wa_link'`).
select throws_ok(
  format($$ insert into public.activities (organization_id, contact_id, type, body, metadata)
            values (%L, %L, 'whatsapp', 'Texto de prueba', '{"template_name": "Primer contacto"}') $$,
         :'org_a', :'contact_wa'),
  '23514', null, '9.11 ni sin "via"');
select throws_ok(
  format($$ insert into public.activities (organization_id, contact_id, type, body, metadata)
            values (%L, %L, 'whatsapp', 'Texto de prueba', '{"via": null}') $$,
         :'org_a', :'contact_wa'),
  '23514', null, '9.12 ni con "via" nulo');
select throws_ok(
  format($$ insert into public.activities (organization_id, contact_id, type, body, metadata)
            values (%L, %L, 'whatsapp', 'Texto de prueba', '{"via": "wa_link", "sent": true}') $$,
         :'org_a', :'contact_wa'),
  '23514', null, '9.13 ni con otras claves (CierreFlow no puede saber si se envió)');
select throws_ok(
  format($$ insert into public.activities (organization_id, contact_id, type, body, metadata)
            values (%L, %L, 'whatsapp', 'Texto de prueba', %L) $$,
         :'org_a', :'contact_wa', jsonb_build_object('via', 'wa_link', 'template_name', repeat('p', 61))::text),
  '23514', null, '9.14 el nombre de la plantilla no pasa de 60 caracteres');
select throws_ok(
  format($$ insert into public.activities (organization_id, contact_id, type, body, metadata)
            values (%L, %L, 'whatsapp', 'Texto de prueba', '{"via": "wa_link", "template_name": ""}') $$,
         :'org_a', :'contact_wa'),
  '23514', null, '9.15 ni va vacío');
select throws_ok(
  format($$ insert into public.activities (organization_id, contact_id, type, body, metadata)
            values (%L, %L, 'whatsapp', 'Texto de prueba', '{"via": "wa_link", "template_name": 5}') $$,
         :'org_a', :'contact_wa'),
  '23514', null, '9.16 y es texto');
select throws_ok(
  format('update public.activities set metadata = %L where contact_id = %L and body = %L',
         '{"via": "wa_link"}', :'contact_wa', 'Le escribí desde mi celular'),
  '42501', null, '9.17 nadie cambia la metadata de una actividad ya registrada');
select throws_ok(
  format($$ insert into public.activities (organization_id, lead_id, type, metadata)
            values (%L, %L, 'stage_change', '{"to_stage_name": "Ganado"}') $$, :'org_a', :'lead_wa'),
  '42501', null, '9.18 nadie registra a mano un cambio de etapa (la política lo impide)');

-- El historial automático del cambio de etapa (trigger) sigue guardando su metadata.
select id as stage_a_second from public.pipeline_stages where pipeline_id = :'pipeline_a' and position = 1 \gset
update public.leads set stage_id = :'stage_a_second' where id = :'lead_wa';
select is(
  (select metadata ->> 'to_stage_name' from public.activities where lead_id = :'lead_wa' and type = 'stage_change'),
  (select name from public.pipeline_stages where id = :'stage_a_second'),
  '9.19 el cambio de etapa sigue quedando en el historial con sus datos');
select pg_temp.logout();

-- ── 10. lead_list y task_list: teléfono y nombre del contacto ───────────────
select has_column('public', 'lead_list', 'contact_phone', '10.1 lead_list tiene contact_phone');
select has_column('public', 'lead_list', 'contact_first_name', '10.2 y contact_first_name');
select has_column('public', 'task_list', 'contact_phone', '10.3 task_list tiene contact_phone');
select has_column('public', 'task_list', 'contact_first_name', '10.4 y contact_first_name');
select is(
  (select array_agg(a.attname::text order by a.attnum) from (
     select attname, attnum from pg_attribute
     where attrelid = 'public.lead_list'::regclass and attnum > 0 and not attisdropped
     order by attnum desc limit 2) as a),
  array['contact_phone', 'contact_first_name'],
  '10.5 en lead_list son las dos últimas columnas (las demás no cambian de lugar)');
select is(
  (select array_agg(a.attname::text order by a.attnum) from (
     select attname, attnum from pg_attribute
     where attrelid = 'public.task_list'::regclass and attnum > 0 and not attisdropped
     order by attnum desc limit 2) as a),
  array['contact_phone', 'contact_first_name'],
  '10.6 en task_list también');
select is(
  (select count(*)::int from pg_class c
   where c.oid in ('public.lead_list'::regclass, 'public.task_list'::regclass)
     and exists (select 1 from unnest(c.reloptions) as o
                 where lower(o) in ('security_invoker=true', 'security_invoker=on', 'security_invoker=1'))),
  2, '10.7 las dos vistas siguen con security_invoker (aplican la RLS de quien consulta)');

select pg_temp.login_as(:'member_a');
insert into public.tasks (organization_id, title, lead_id) values (:'org_a', 'Llamar por la afinación', :'lead_wa');
insert into public.tasks (organization_id, title, contact_id) values (:'org_a', 'Mandar ubicación a Paola', :'contact_wa');
insert into public.tasks (organization_id, title) values (:'org_a', 'Tarea sin contacto');
select results_eq(
  format('select contact_phone, contact_first_name from public.lead_list where id = %L', :'lead_wa'),
  $$ values ('+525512345678'::text, 'Paola'::text) $$,
  '10.8 lead_list trae el teléfono y el nombre (sin apellido) del contacto');
select results_eq(
  format('select contact_phone, contact_first_name from public.search_leads(%L, null) where id = %L',
         :'org_a', :'lead_wa'),
  $$ values ('+525512345678'::text, 'Paola'::text) $$,
  '10.9 search_leads sigue funcionando y también los trae');
select results_eq(
  format($$ select title, contact_phone, contact_first_name from public.task_list
            where organization_id = %L
              and title in ('Llamar por la afinación', 'Mandar ubicación a Paola', 'Tarea sin contacto')
            order by title collate "C" $$, :'org_a'),
  $$ values ('Llamar por la afinación'::text, '+525512345678'::text, 'Paola'::text),
            ('Mandar ubicación a Paola', '+525512345678', 'Paola'),
            ('Tarea sin contacto', null, null) $$,
  '10.10 task_list los trae del contacto de la tarea o del contacto de su oportunidad (y nada si no tiene)');

select pg_temp.login_as(:'owner_b');
insert into public.contacts (organization_id, first_name, phone) values (:'org_b', 'Bruno', '+525598765432');
select id as contact_b from public.contacts where organization_id = :'org_b' and first_name = 'Bruno' \gset
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
values (:'org_b', :'contact_b', :'pipeline_b', :'stage_b_new', 'Servicio de Org B');
select id as lead_b from public.leads where organization_id = :'org_b' and title = 'Servicio de Org B' \gset
insert into public.tasks (organization_id, title, lead_id) values (:'org_b', 'Tarea de Org B', :'lead_b');
select results_eq(
  'select contact_phone, contact_first_name from public.lead_list',
  $$ values ('+525598765432'::text, 'Bruno'::text) $$,
  '10.11 el owner de Org B solo ve su oportunidad en lead_list, ninguna de Org A');
select pg_temp.login_as(:'member_a');
select is(
  (select count(*)::int from public.lead_list where organization_id <> :'org_a' or contact_phone = '+525598765432'),
  0, '10.12 member_a no ve oportunidades de Org B en lead_list');
select is((select count(*)::int from public.search_leads(:'org_b', null)), 0, '10.13 ni con search_leads');
select is(
  (select count(*)::int from public.task_list where organization_id <> :'org_a' or contact_phone = '+525598765432'),
  0, '10.14 ni tareas de Org B en task_list');
select pg_temp.logout();

select * from finish();
rollback;
