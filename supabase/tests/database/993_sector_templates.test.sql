-- Plantillas por giro (preparación del piloto, 2026-11-19; diseño §1.9 y §1.10).
-- create_organization(nombre, request_id, giro) crea el negocio con el embudo de su giro (las etapas abiertas del
-- catálogo, en orden, y al final Ganado y Perdido) y le copia las 5 plantillas de mensaje del giro. Sin giro queda
-- 'general', con las mismas 6 etapas de siempre.
-- apply_sector_template(negocio) aplica a un negocio que ya existe el embudo y las plantillas del giro guardado en
-- organizations.sector: conserva las etapas abiertas con el mismo nombre (sin importar mayúsculas), quita las demás
-- solo si no tienen oportunidades (tampoco en la papelera), agrega las que faltan, no toca Ganado ni Perdido y nunca
-- borra ni cambia plantillas. Solo Owner y Admin.
-- La redacción de las plantillas no es parte del contrato: se compara contra el catálogo (sector_message_templates).
begin;
\ir _fixtures.psql

select plan(82);

\set rid1 '5e000000-0000-4000-8000-000000000001'
\set no_org 'fe000000-0000-4000-8000-000000000001'
\set user_null 'fddddddd-0000-4000-8000-000000000007'

-- Cuentas extra: fddddddd-…-1 a 6 crean un negocio de cada giro (cada cuenta puede ser dueña de 2 como máximo) y
-- fddddddd-…-7 crea uno con el giro en null. El trigger handle_new_user crea sus perfiles.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('fddddddd-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', format('test.sector.%s@example.com', n), now(),
       '{"provider":"email","providers":["email"]}', json_build_object('full_name', format('Cuenta Giro %s', n)),
       now(), now()
from generate_series(1, 7) as g(n);

-- ── Ayudas ──────────────────────────────────────────────────────────────────
-- Etapas de un negocio como "posición nombre tipo", en orden.
create function pg_temp.stages_of(p_org uuid) returns text[] language sql as $$
  select array_agg(concat_ws(' ', s.position, s.name, s.stage_type) order by s.position)
  from public.pipeline_stages s where s.organization_id = p_org;
$$;

-- Lo que debe tener un negocio nuevo de ese giro: sus etapas abiertas en 0..n-1, Ganado en n y Perdido en n+1.
create function pg_temp.expected_stages(p_sector text) returns text[] language sql as $$
  select array_agg(concat_ws(' ', u.ord - 1, u.name, 'open') order by u.ord)
         || array[concat_ws(' ', count(*), 'Ganado', 'won'), concat_ws(' ', count(*) + 1, 'Perdido', 'lost')]
  from public.business_sectors b cross join lateral unnest(b.stages) with ordinality as u(name, ord)
  where b.code = p_sector;
$$;

-- Plantillas de un negocio y del catálogo de un giro, en el mismo formato.
create function pg_temp.templates_of(p_org uuid) returns text[] language sql as $$
  select coalesce(array_agg(concat_ws(' | ', t.template_key, t.name, t.body, t.sort_order)
                            order by t.template_key, t.name), '{}')
  from public.message_templates t where t.organization_id = p_org;
$$;
create function pg_temp.catalog_templates(p_sector text) returns text[] language sql as $$
  select coalesce(array_agg(concat_ws(' | ', t.template_key, t.name, t.body, t.sort_order)
                            order by t.template_key, t.name), '{}')
  from public.sector_message_templates t where t.sector_code = p_sector;
$$;

-- Huellas completas (con ids) para comprobar que nada cambió.
create function pg_temp.stage_snapshot(p_org uuid) returns text language sql as $$
  select string_agg(concat_ws(' ', s.id, s.position, s.name, s.stage_type, s.color), ' | ' order by s.position)
  from public.pipeline_stages s where s.organization_id = p_org;
$$;
create function pg_temp.template_snapshot(p_org uuid) returns text language sql as $$
  select coalesce(string_agg(concat_ws(' ', t.id, t.template_key, t.name, t.body, t.sort_order, t.created_by),
                             ' | ' order by t.id), '')
  from public.message_templates t where t.organization_id = p_org;
$$;

-- Una lista JSON de nombres, ordenada (el orden de added/removed/kept no es parte del contrato).
create function pg_temp.sorted(p_list jsonb) returns text[] language sql as $$
  select coalesce(array_agg(x order by x collate "C"), '{}') from jsonb_array_elements_text(p_list) as t(x);
$$;

-- Llama a apply_sector_template y devuelve su resultado o, si falla, {"sqlstate", "error"} (sin abortar la prueba).
create function pg_temp.try_apply(p_org uuid) returns jsonb language plpgsql as $$
begin
  return coalesce(public.apply_sector_template(p_org),
                  jsonb_build_object('error', 'apply_sector_template devolvió null'));
exception when others then
  return jsonb_build_object('sqlstate', sqlstate, 'error', sqlerrm);
end $$;
grant execute on function pg_temp.try_apply(uuid) to authenticated;

-- ── 1. Estructura y permisos ────────────────────────────────────────────────
select has_function('public', 'create_organization', array['text', 'uuid', 'text'],
  '1.1 existe create_organization(nombre, request_id, giro)');
select hasnt_function('public', 'create_organization', array['text'],
  '1.2 sin la versión (nombre): una sola firma para PostgREST');
select hasnt_function('public', 'create_organization', array['text', 'uuid'],
  '1.3 sin la versión (nombre, request_id)');
select function_returns('public', 'create_organization', array['text', 'uuid', 'text'], 'uuid',
  '1.4 create_organization devuelve el id del negocio');
select ok(coalesce((select prosecdef from pg_proc
                    where oid = to_regprocedure('public.create_organization(text, uuid, text)')), false),
  '1.5 create_organization sigue siendo security definer');
select has_function('public', 'apply_sector_template', array['uuid'], '1.6 existe apply_sector_template(negocio)');
select function_returns('public', 'apply_sector_template', array['uuid'], 'jsonb',
  '1.7 apply_sector_template devuelve jsonb');
select is((select prosecdef from pg_proc where oid = to_regprocedure('public.apply_sector_template(uuid)')), false,
  '1.8 apply_sector_template es security invoker (aplica la RLS de quien llama)');
select ok(coalesce(has_function_privilege('authenticated',
                     to_regprocedure('public.create_organization(text, uuid, text)')::oid, 'execute'), false)
          and coalesce(has_function_privilege('authenticated',
                         to_regprocedure('public.apply_sector_template(uuid)')::oid, 'execute'), false),
  '1.9 authenticated puede ejecutar las dos');
select ok(not coalesce(has_function_privilege('anon',
                         to_regprocedure('public.create_organization(text, uuid, text)')::oid, 'execute'), true)
          and not coalesce(has_function_privilege('anon',
                             to_regprocedure('public.apply_sector_template(uuid)')::oid, 'execute'), true),
  '1.10 anon no puede ejecutar ninguna');

-- ── 2. Crear un negocio con giro ────────────────────────────────────────────
-- El catálogo (diseño §1.1) es la base de lo que se espera abajo.
select results_eq(
  $$ select code, name, stages from public.business_sectors order by code collate "C" $$,
  $$ values ('aesthetic_clinic'::text, 'Clínica estética'::text,
             array['Nuevo', 'Valoración agendada', 'Valoración realizada', 'Cotización enviada', 'Tratamiento agendado']),
            ('agency', 'Agencia', array['Nuevo', 'Reunión inicial', 'Propuesta enviada', 'Negociación']),
            ('auto_repair', 'Taller automotriz',
             array['Nuevo', 'Diagnóstico', 'Cotización enviada', 'Autorizado', 'En reparación']),
            ('barbershop', 'Barbería', array['Nuevo', 'Cita agendada', 'Cita confirmada']),
            ('general', 'Servicios en general', array['Nuevo', 'Contactado', 'Cotización enviada', 'Negociación']),
            ('gym', 'Gimnasio', array['Nuevo', 'Clase de prueba agendada', 'Clase de prueba tomada', 'Plan ofrecido']) $$,
  '2.1 hay 6 giros con sus etapas abiertas en orden (Ganado y Perdido no van en el catálogo)');

-- outsider todavía no es dueño de ningún negocio.
select count(*)::int as orgs_before from public.organizations \gset
select pg_temp.login_as(:'outsider');
select throws_ok(format('select public.create_organization(%L, null, %L)', 'Florería Prueba', 'florist'), '22023',
  'Elige un giro de la lista.', '2.2 un giro que no está en el catálogo se rechaza');
select pg_temp.logout();
select is((select count(*)::int from public.organizations), :orgs_before, '2.3 y no se crea ningún negocio');

select pg_temp.login_as(:'outsider');
select public.create_organization('Taller Prueba', :'rid1', 'auto_repair') as org_t \gset
select pg_temp.logout();
select is((select sector from public.organizations where id = :'org_t'), 'auto_repair',
  '2.4 el negocio guarda su giro');
select results_eq(
  format($$ select position, name, stage_type from public.pipeline_stages
            where organization_id = %L order by position $$, :'org_t'),
  $$ values (0, 'Nuevo'::text, 'open'::text), (1, 'Diagnóstico', 'open'), (2, 'Cotización enviada', 'open'),
            (3, 'Autorizado', 'open'), (4, 'En reparación', 'open'), (5, 'Ganado', 'won'), (6, 'Perdido', 'lost') $$,
  '2.5 taller automotriz: sus 5 etapas abiertas en orden y luego Ganado y Perdido (posiciones 0 a 6)');
select is((select array_agg(template_key order by template_key collate "C") from public.message_templates
           where organization_id = :'org_t'),
  array['appointment_reminder', 'first_contact', 'quote_follow_up', 'reactivation', 'thanks'],
  '2.6 recibe 5 plantillas de mensaje, una de cada clave');
select is(pg_temp.templates_of(:'org_t'), pg_temp.catalog_templates('auto_repair'),
  '2.7 con el nombre, el texto y el orden de las plantillas de su giro');
select is((select count(*)::int from public.message_templates
           where organization_id = :'org_t' and created_by = :'outsider'), 5,
  '2.8 creadas a nombre de quien creó el negocio');

-- Sin giro: 'general', igual que antes.
select pg_temp.login_as(:'outsider');
select public.create_organization('Negocio General') as org_g \gset
select pg_temp.logout();
select is((select sector from public.organizations where id = :'org_g'), 'general',
  '2.9 sin giro, el negocio queda como "Servicios en general"');
select results_eq(
  format($$ select position, name, stage_type from public.pipeline_stages
            where organization_id = %L order by position $$, :'org_g'),
  $$ values (0, 'Nuevo'::text, 'open'::text), (1, 'Contactado', 'open'), (2, 'Cotización enviada', 'open'),
            (3, 'Negociación', 'open'), (4, 'Ganado', 'won'), (5, 'Perdido', 'lost') $$,
  '2.10 con las mismas 6 etapas de siempre');
select is(pg_temp.templates_of(:'org_g'), pg_temp.catalog_templates('general'),
  '2.11 y las plantillas del giro general');

select pg_temp.login_as(:'user_null');
select public.create_organization('Negocio Sin Giro', null, null) as org_n \gset
select pg_temp.logout();
select is((select sector from public.organizations where id = :'org_n'), 'general',
  '2.12 con el giro en null también queda "general"');
select is(pg_temp.stages_of(:'org_n') || pg_temp.templates_of(:'org_n'),
  pg_temp.stages_of(:'org_g') || pg_temp.templates_of(:'org_g'),
  '2.13 con el mismo embudo y las mismas plantillas que sin giro');

-- Un negocio de cada giro del catálogo, cada uno con su propia cuenta.
create temp table sector_orgs (sector text primary key, org_id uuid, error text);
create function pg_temp.create_one_per_sector() returns void language plpgsql as $$
declare
  r record;
  v_org uuid;
begin
  for r in select b.code, b.name, row_number() over (order by b.sort_order, b.code) as n
           from public.business_sectors b order by b.sort_order, b.code loop
    begin
      perform pg_temp.login_as(('fddddddd-0000-4000-8000-' || lpad(r.n::text, 12, '0'))::uuid);
      v_org := public.create_organization('Negocio ' || r.name, null, r.code);
      perform pg_temp.logout();
      insert into pg_temp.sector_orgs values (r.code, v_org, null);
    exception when others then
      perform pg_temp.logout();
      insert into pg_temp.sector_orgs values (r.code, null, sqlstate || ': ' || sqlerrm);
    end;
  end loop;
end $$;
select pg_temp.create_one_per_sector();

select is((select coalesce(array_agg(sector || ': ' || error order by sector), '{}') from pg_temp.sector_orgs
           where error is not null),
  '{}'::text[], '2.14 se puede crear un negocio de cada giro');
select is((select count(*)::int from pg_temp.sector_orgs so
           join public.organizations o on o.id = so.org_id and o.sector = so.sector), 6,
  '2.15 los 6 negocios guardan su giro');
select is((select coalesce(array_agg(sector order by sector), '{}') from pg_temp.sector_orgs
           where pg_temp.stages_of(org_id) is distinct from pg_temp.expected_stages(sector)),
  '{}'::text[],
  '2.16 cada giro crea sus etapas abiertas del catálogo en orden y luego Ganado (won) y Perdido (lost), con posiciones seguidas');
select is((select coalesce(array_agg(sector order by sector), '{}') from pg_temp.sector_orgs
           where cardinality(pg_temp.templates_of(org_id)) <> 5
              or pg_temp.templates_of(org_id) is distinct from pg_temp.catalog_templates(sector)),
  '{}'::text[], '2.17 y las 5 plantillas de mensaje de su giro');

-- ── 3. Envíos repetidos ─────────────────────────────────────────────────────
-- outsider ya es dueño de 2 negocios: repetir la petición devuelve el que ya creó (no el error del máximo).
select pg_temp.login_as(:'outsider');
select is(public.create_organization('Taller Prueba', :'rid1', 'auto_repair'), :'org_t'::uuid,
  '3.1 el mismo request_id devuelve el mismo negocio');
select pg_temp.logout();
select is((select count(*)::int from public.organizations where created_by = :'outsider'), 2,
  '3.2 no se crea otro negocio');
select is(format('%s etapas, %s plantillas', cardinality(pg_temp.stages_of(:'org_t')),
                 cardinality(pg_temp.templates_of(:'org_t'))),
  '7 etapas, 5 plantillas', '3.3 ni otras etapas ni otras plantillas');

-- ── 4. Quién puede aplicar la plantilla del giro ────────────────────────────
select pg_temp.stage_snapshot(:'org_a') as stages_a0 \gset
select pg_temp.login_anon();
select throws_ok(format('select public.apply_sector_template(%L)', :'org_a'), '42501', null,
  '4.1 sin sesión no se puede');
select pg_temp.login_as(:'member_a');
select throws_ok(format('select public.apply_sector_template(%L)', :'org_a'), '42501',
  'No tienes permiso para editar este embudo.', '4.2 un miembro (member) no puede');
select pg_temp.login_as(:'owner_b');
select throws_ok(format('select public.apply_sector_template(%L)', :'org_a'), '42501',
  'No tienes permiso para editar este embudo.', '4.3 el dueño de otro negocio no puede aplicarla en la Org A');
select throws_ok(format('select public.apply_sector_template(%L)', :'no_org'), '42501',
  'No tienes permiso para editar este embudo.', '4.4 un negocio que no existe responde lo mismo (no revela nada)');
select is(pg_temp.try_apply(:'org_b') ->> 'error', null, '4.5 el dueño sí puede, en su negocio');
select pg_temp.login_as(:'admin_a');
select pg_temp.try_apply(:'org_a') as r0 \gset
select pg_temp.logout();
select is(:'r0'::jsonb - 'kept', '{"sector": "general", "added": [], "removed": [], "templates_added": 0, "templates_skipped": 0}'::jsonb,
  '4.6 un admin también puede; la Org A ya tiene el embudo y las plantillas del giro general: no cambia nada');
select is(pg_temp.sorted(:'r0'::jsonb -> 'kept'), array['Contactado', 'Cotización enviada', 'Negociación', 'Nuevo'],
  '4.7 y conserva sus 4 etapas abiertas');
select is(pg_temp.stage_snapshot(:'org_a'), :'stages_a0', '4.8 el embudo de la Org A queda igual');

-- ── 5. Aplicar otro giro a la Org A (general → barbería) ───────────────────
-- Barbería: Nuevo, Cita agendada, Cita confirmada. Se conserva Nuevo; se quitan Contactado, Cotización enviada y
-- Negociación; se agregan Cita agendada y Cita confirmada.
select pg_temp.login_as(:'owner_a');
select lives_ok(format('update public.organizations set sector = %L where id = %L', 'barbershop', :'org_a'),
  '5.1 el dueño cambia el giro del negocio');
select pg_temp.logout();
select is((select sector from public.organizations where id = :'org_a'), 'barbershop',
  '5.2 el negocio queda como barbería');

-- Oportunidades: una en Nuevo, dos en Contactado y una en Negociación que está en la papelera.
select id as stage_a_contacted from public.pipeline_stages where pipeline_id = :'pipeline_a' and name = 'Contactado' \gset
select id as stage_a_negotiation from public.pipeline_stages
where pipeline_id = :'pipeline_a' and name = 'Negociación' \gset
insert into public.contacts (organization_id, first_name) values (:'org_a', 'Cliente Barbería');
select id as c_barber from public.contacts where organization_id = :'org_a' and first_name = 'Cliente Barbería' \gset
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, deleted_at) values
  (:'org_a', :'c_barber', :'pipeline_a', :'stage_a_new', 'Corte clásico', null),
  (:'org_a', :'c_barber', :'pipeline_a', :'stage_a_contacted', 'Afeitado', null),
  (:'org_a', :'c_barber', :'pipeline_a', :'stage_a_contacted', 'Barba', null),
  (:'org_a', :'c_barber', :'pipeline_a', :'stage_a_negotiation', 'Paquete novio', now());
select id as l_cut from public.leads where organization_id = :'org_a' and title = 'Corte clásico' \gset
select id as l_shave from public.leads where organization_id = :'org_a' and title = 'Afeitado' \gset
select id as l_beard from public.leads where organization_id = :'org_a' and title = 'Barba' \gset
select id as l_groom from public.leads where organization_id = :'org_a' and title = 'Paquete novio' \gset

-- Plantillas (se revisan en la sección 6): la Org A tiene las 5 del giro general. Se quitan la de recordatorio y la
-- de agradecimiento, y se agregan 2 hechas a mano: "Promoción de temporada" y otra con el nombre de la plantilla
-- de agradecimiento de barbería escrito en minúsculas.
delete from public.message_templates
where organization_id = :'org_a' and template_key in ('appointment_reminder', 'thanks');
insert into public.message_templates (organization_id, name, body, created_by)
values (:'org_a', 'Promoción de temporada', 'Hola {nombre}, te esperamos en {negocio}.', :'owner_a');
insert into public.message_templates (organization_id, name, body, created_by)
select :'org_a', lower(t.name), 'Gracias por venir, {nombre}.', :'owner_a'
from public.sector_message_templates t where t.sector_code = 'barbershop' and t.template_key = 'thanks';
create temp table templates_a_before as
  select id, template_key, name, body, sort_order, created_by from public.message_templates
  where organization_id = :'org_a';

select pg_temp.stage_snapshot(:'org_a') as stages_a1 \gset
select pg_temp.template_snapshot(:'org_a') as templates_a1 \gset
select pg_temp.login_as(:'owner_a');
select pg_temp.try_apply(:'org_a') as e1 \gset
select pg_temp.logout();
select is(:'e1'::jsonb ->> 'sqlstate', 'P0001',
  '5.3 con oportunidades en etapas que se quitarían, no se aplica (P0001)');
select is(
  replace(:'e1'::jsonb ->> 'error', 'Negociación (1), Contactado (2)', 'Contactado (2), Negociación (1)'),
  'No se puede aplicar la plantilla: estas etapas tienen oportunidades: Contactado (2), Negociación (1). '
  'Muévelas a otra etapa primero.',
  '5.4 el mensaje nombra cada etapa con cuántas oportunidades tiene, contando la papelera (y solo esas)');
select is(pg_temp.stage_snapshot(:'org_a'), :'stages_a1', '5.5 y no cambia ninguna etapa');
select is(pg_temp.template_snapshot(:'org_a'), :'templates_a1', '5.6 ni ninguna plantilla');

-- Se mueven las de Contactado (una a Nuevo y otra a Ganado). La de la papelera sigue en Negociación.
select pg_temp.login_as(:'owner_a');
update public.leads set stage_id = :'stage_a_new' where id = :'l_shave';
update public.leads set stage_id = :'stage_a_won' where id = :'l_beard';
select throws_ok(format('select public.apply_sector_template(%L)', :'org_a'), 'P0001',
  'No se puede aplicar la plantilla: estas etapas tienen oportunidades: Negociación (1). Muévelas a otra etapa primero.',
  '5.7 una oportunidad en la papelera también impide quitar su etapa');
select pg_temp.logout();

-- La de la papelera se borra definitivamente (como lo hace la purga de 30 días).
delete from public.leads where id = :'l_groom';
select max(id) as audit_before from public.audit_logs \gset
select pg_temp.login_as(:'owner_a');
select pg_temp.try_apply(:'org_a') as r1 \gset
select pg_temp.logout();
select max(id) as audit_after from public.audit_logs \gset

select is(:'r1'::jsonb ->> 'error', null, '5.8 sin oportunidades en esas etapas, la plantilla se aplica');
select is((select array_agg(k order by k collate "C") from jsonb_object_keys(:'r1'::jsonb) as t(k)),
  array['added', 'kept', 'removed', 'sector', 'templates_added', 'templates_skipped'],
  '5.9 devuelve sector, added, removed, kept, templates_added y templates_skipped');
select is(:'r1'::jsonb ->> 'sector', 'barbershop', '5.10 usa el giro guardado en el negocio');
select is(pg_temp.sorted(:'r1'::jsonb -> 'added'), array['Cita agendada', 'Cita confirmada'],
  '5.11 agrega las etapas del giro que faltaban');
select is(pg_temp.sorted(:'r1'::jsonb -> 'removed'), array['Contactado', 'Cotización enviada', 'Negociación'],
  '5.12 quita las etapas abiertas que no son del giro');
select is(:'r1'::jsonb -> 'kept', '["Nuevo"]'::jsonb, '5.13 conserva la que tiene el mismo nombre');
select results_eq(
  format($$ select position, name, stage_type from public.pipeline_stages
            where organization_id = %L order by position $$, :'org_a'),
  $$ values (0, 'Nuevo'::text, 'open'::text), (1, 'Cita agendada', 'open'), (2, 'Cita confirmada', 'open'),
            (3, 'Ganado', 'won'), (4, 'Perdido', 'lost') $$,
  '5.14 el embudo queda en el orden del giro, con Ganado y Perdido al final y posiciones seguidas (0 a 4)');
select results_eq(
  format($$ select id, name, stage_type from public.pipeline_stages where id in (%L, %L, %L) order by position $$,
         :'stage_a_new', :'stage_a_won', :'stage_a_lost'),
  format($$ values (%L::uuid, 'Nuevo'::text, 'open'::text), (%L::uuid, 'Ganado', 'won'), (%L::uuid, 'Perdido', 'lost') $$,
         :'stage_a_new', :'stage_a_won', :'stage_a_lost'),
  '5.15 Nuevo, Ganado y Perdido son las mismas etapas de antes (mismo id, nombre y tipo)');
select results_eq(
  format($$ select id, stage_id from public.leads where organization_id = %L order by title collate "C" $$, :'org_a'),
  format($$ values (%L::uuid, %L::uuid), (%L::uuid, %L::uuid), (%L::uuid, %L::uuid) $$,
         :'l_shave', :'stage_a_new', :'l_beard', :'stage_a_won', :'l_cut', :'stage_a_new'),
  '5.16 las oportunidades se quedan en su etapa (la que estaba en Nuevo sigue en Nuevo)');

-- ── 6. Las plantillas que ya existían no se borran ni se cambian ────────────
-- Antes de aplicar, la Org A tenía 3 plantillas del giro general (primer contacto, seguimiento de cotización y
-- reactivar), "Promoción de temporada" y "agradecimiento" (hecha a mano). Se agregan las 5 de barbería: las que
-- chocan por nombre (sin importar mayúsculas) llevan el giro entre paréntesis; ninguna existente cambia.
select is(format('%s|%s', :'r1'::jsonb -> 'templates_added', :'r1'::jsonb -> 'templates_skipped'), '5|0',
  '6.1 agrega las 5 plantillas de barbería (ninguna se queda fuera)');
select is((select count(*)::int from (select * from pg_temp.templates_a_before
                                      except
                                      select id, template_key, name, body, sort_order, created_by
                                      from public.message_templates) as d), 0,
  '6.2 todas las plantillas que había siguen ahí, sin cambios');
select is((select count(*)::int from public.message_templates
           where organization_id = :'org_a' and name = 'Promoción de temporada' and template_key is null
             and body = 'Hola {nombre}, te esperamos en {negocio}.'), 1,
  '6.3 también la que se hizo a mano');
select is((select count(*)::int from public.message_templates m
           join public.sector_message_templates s
             on s.sector_code = 'barbershop' and s.template_key = m.template_key
           where m.organization_id = :'org_a' and m.source_sector = 'barbershop'
             and m.body = s.body and m.sort_order = s.sort_order and m.created_by = :'owner_a'), 5,
  '6.4 las nuevas tienen el texto del giro, vienen de barbería y están a nombre de quien aplicó la plantilla');
select is((select array_agg(name order by name collate "C") from public.message_templates
           where organization_id = :'org_a' and source_sector = 'barbershop'),
  array['Agradecimiento (Barbería)', 'Primer contacto (Barbería)', 'Reactivar cliente (Barbería)',
        'Recordatorio de cita', 'Seguimiento de cotización (Barbería)'],
  '6.5 si el nombre ya existía (también en minúsculas), la nueva lleva el giro entre paréntesis');
select is((select count(*)::int from public.message_templates where organization_id = :'org_a'),
  (select count(*)::int + 5 from pg_temp.templates_a_before), '6.6 en total hay 5 plantillas más');

-- ── 7. Aplicarla dos veces ──────────────────────────────────────────────────
select pg_temp.stage_snapshot(:'org_a') as stages_a2 \gset
select pg_temp.template_snapshot(:'org_a') as templates_a2 \gset
select pg_temp.login_as(:'owner_a');
select pg_temp.try_apply(:'org_a') as r2 \gset
select pg_temp.logout();
select is(:'r2'::jsonb - 'kept', '{"sector": "barbershop", "added": [], "removed": [], "templates_added": 0, "templates_skipped": 0}'::jsonb,
  '7.1 la segunda vez no agrega ni quita etapas ni plantillas');
select is(pg_temp.sorted(:'r2'::jsonb -> 'kept'), array['Cita agendada', 'Cita confirmada', 'Nuevo'],
  '7.2 conserva las 3 etapas del giro');
select is(pg_temp.stage_snapshot(:'org_a'), :'stages_a2', '7.3 el embudo queda idéntico (mismas etapas, nombres y posiciones)');
select is(pg_temp.template_snapshot(:'org_a'), :'templates_a2', '7.4 y las plantillas también');

-- ── 8. Ganado y Perdido no se tocan aunque los hayan renombrado ─────────────
-- En "Negocio General" (de outsider) Ganado se llama "Vendido" y Negociación se escribió "negociación". Luego el
-- giro cambia a agencia: Nuevo, Reunión inicial, Propuesta enviada, Negociación.
update public.pipeline_stages set name = 'Vendido' where organization_id = :'org_g' and stage_type = 'won';
update public.pipeline_stages set name = 'negociación' where organization_id = :'org_g' and name = 'Negociación';
update public.organizations set sector = 'agency' where id = :'org_g';
select id as g_new from public.pipeline_stages where organization_id = :'org_g' and name = 'Nuevo' \gset
select id as g_negotiation from public.pipeline_stages where organization_id = :'org_g' and name = 'negociación' \gset
select id as g_won from public.pipeline_stages where organization_id = :'org_g' and stage_type = 'won' \gset
select id as g_lost from public.pipeline_stages where organization_id = :'org_g' and stage_type = 'lost' \gset
select pg_temp.login_as(:'outsider');
select pg_temp.try_apply(:'org_g') as r3 \gset
select pg_temp.logout();

select is(:'r3'::jsonb - 'kept' - 'added' - 'removed', '{"sector": "agency", "templates_added": 5, "templates_skipped": 0}'::jsonb,
  '8.1 se aplica el giro agencia y se agregan sus 5 plantillas junto a las de servicios en general');
select is(pg_temp.sorted(:'r3'::jsonb -> 'added'), array['Propuesta enviada', 'Reunión inicial'],
  '8.2 agrega las etapas que faltan');
select is(pg_temp.sorted(:'r3'::jsonb -> 'removed'), array['Contactado', 'Cotización enviada'],
  '8.3 quita solo las etapas abiertas que no son del giro (Vendido no cuenta)');
select is((select array_agg(lower(x) order by lower(x) collate "C")
           from jsonb_array_elements_text(:'r3'::jsonb -> 'kept') as t(x)),
  array['negociación', 'nuevo'], '8.4 conserva Nuevo y negociación (el nombre se compara sin importar mayúsculas)');
select results_eq(
  format($$ select position, lower(name), stage_type from public.pipeline_stages
            where organization_id = %L order by position $$, :'org_g'),
  $$ values (0, 'nuevo'::text, 'open'::text), (1, 'reunión inicial', 'open'), (2, 'propuesta enviada', 'open'),
            (3, 'negociación', 'open'), (4, 'vendido', 'won'), (5, 'perdido', 'lost') $$,
  '8.5 la etapa conservada toma el lugar de su nombre en el giro; Vendido y Perdido quedan al final');
select results_eq(
  format($$ select id, name, stage_type from public.pipeline_stages where id in (%L, %L) order by position $$,
         :'g_won', :'g_lost'),
  format($$ values (%L::uuid, 'Vendido'::text, 'won'::text), (%L::uuid, 'Perdido', 'lost') $$, :'g_won', :'g_lost'),
  '8.6 la etapa ganada sigue siendo la misma y se sigue llamando Vendido');
select results_eq(
  format($$ select id, position from public.pipeline_stages where id in (%L, %L) order by position $$,
         :'g_new', :'g_negotiation'),
  format($$ values (%L::uuid, 0), (%L::uuid, 3) $$, :'g_new', :'g_negotiation'),
  '8.7 las etapas conservadas son las mismas (mismo id)');

-- ── 9. Bitácora ─────────────────────────────────────────────────────────────
-- Lo que hizo la sección 5 (entre audit_before y audit_after) queda registrado como cualquier cambio de etapas.
select is((select array_agg(subject_label order by subject_label collate "C") from public.audit_logs
           where organization_id = :'org_a' and table_name = 'pipeline_stages' and action = 'insert'
             and id > :audit_before and id <= :audit_after),
  array['Cita agendada', 'Cita confirmada'], '9.1 cada etapa agregada queda en la bitácora');
select is((select array_agg(subject_label order by subject_label collate "C") from public.audit_logs
           where organization_id = :'org_a' and table_name = 'pipeline_stages' and action = 'delete'
             and id > :audit_before and id <= :audit_after),
  array['Contactado', 'Cotización enviada', 'Negociación'], '9.2 y cada etapa quitada');
select is((select count(*)::int from public.audit_logs
           where organization_id = :'org_a' and table_name = 'pipeline_stages'
             and id > :audit_before and id <= :audit_after and actor_id is distinct from :'owner_a'),
  0, '9.3 a nombre de quien aplicó la plantilla');

-- ── 10. Ganado o Perdido con el nombre de una etapa del giro ────────────────
-- El nombre de una etapa es único en el embudo: si Ganado se llama como una etapa del giro, no se puede agregar.
-- Se avisa con un mensaje claro y no se cambia nada.
update public.organizations set sector = 'auto_repair' where id = :'org_b';
update public.pipeline_stages set name = 'Autorizado' where organization_id = :'org_b' and stage_type = 'won';
select pg_temp.stage_snapshot(:'org_b') as stages_b0 \gset
select pg_temp.template_snapshot(:'org_b') as templates_b0 \gset
select pg_temp.login_as(:'owner_b');
select throws_ok(format('select public.apply_sector_template(%L)', :'org_b'), 'P0001',
  'No se puede aplicar la plantilla: tu etapa de ventas ganadas se llama "Autorizado", igual que una etapa de tu giro. Cámbiale el nombre y vuelve a intentarlo.',
  '10.1 Ganado con el nombre de una etapa del giro: mensaje claro');
select pg_temp.logout();
select is(pg_temp.stage_snapshot(:'org_b'), :'stages_b0', '10.2 y no cambia ninguna etapa');
select is(pg_temp.template_snapshot(:'org_b'), :'templates_b0', '10.3 ni ninguna plantilla');

-- ── 11. Máximo de 50 plantillas ─────────────────────────────────────────────
-- Con 48 plantillas solo caben 2 de las 5 del giro; las etapas se aplican igual y la respuesta dice cuántas no
-- cupieron. Con 50, no se agrega ninguna y las etapas también se aplican.
update public.pipeline_stages set name = 'Ganado' where organization_id = :'org_b' and stage_type = 'won';
insert into public.message_templates (organization_id, name, body, created_by)
select :'org_b', 'Relleno ' || g, 'Hola {nombre}.', :'owner_b' from generate_series(1, 43) as g;
select is((select count(*)::int from public.message_templates where organization_id = :'org_b'), 48,
  '11.1 la Org B tiene 48 plantillas');
select pg_temp.login_as(:'owner_b');
select pg_temp.try_apply(:'org_b') as r4 \gset
select pg_temp.logout();
select is(format('%s|%s|%s', :'r4'::jsonb ->> 'error', :'r4'::jsonb -> 'templates_added', :'r4'::jsonb -> 'templates_skipped'),
  '|2|3', '11.2 agrega las 2 que caben y avisa que 3 no cupieron');
select is((select count(*)::int from public.message_templates where organization_id = :'org_b'), 50,
  '11.3 el negocio queda en 50 plantillas');
select is((select array_agg(s.name order by s.position) from public.pipeline_stages s where s.organization_id = :'org_b'),
  array['Nuevo', 'Diagnóstico', 'Cotización enviada', 'Autorizado', 'En reparación', 'Ganado', 'Perdido'],
  '11.4 las etapas del giro se aplican aunque no quepan todos los mensajes');
update public.organizations set sector = 'gym' where id = :'org_b';
select pg_temp.login_as(:'owner_b');
select pg_temp.try_apply(:'org_b') as r5 \gset
select pg_temp.logout();
select is(format('%s|%s|%s', :'r5'::jsonb ->> 'error', :'r5'::jsonb -> 'templates_added', :'r5'::jsonb -> 'templates_skipped'),
  '|0|5', '11.5 con 50 plantillas no agrega ninguna, avisa las 5 que no caben y no falla');

select * from finish();
rollback;
