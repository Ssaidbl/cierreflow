-- Línea de tiempo del contacto (vista contact_timeline): sus actividades y las de todas sus oportunidades,
-- indicando de qué oportunidad viene cada una. El modelo no cambia: cada actividad sigue siendo de un contacto
-- o de una oportunidad. La vista es security_invoker: aplica la RLS de activities, leads y contacts.
begin;
\ir _fixtures.psql

select plan(21);

select id as stage_a_contacted from public.pipeline_stages where pipeline_id = :'pipeline_a' and position = 1 \gset

insert into public.contacts (organization_id, first_name, created_by) values
  (:'org_a', 'Ana', :'member_a'),
  (:'org_a', 'Beto', :'member_a'),
  (:'org_b', 'Carla', :'owner_b');
select id as contact_ana from public.contacts where first_name = 'Ana' \gset
select id as contact_beto from public.contacts where first_name = 'Beto' \gset
select id as contact_carla from public.contacts where first_name = 'Carla' \gset

-- Ana: una nota propia y dos oportunidades (una con nota y cambio de etapa). Beto: una oportunidad con nota.
select pg_temp.login_as(:'member_a');
insert into public.activities (organization_id, contact_id, type, body) values (:'org_a', :'contact_ana', 'note', 'Nota de Ana');
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title) values
  (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', 'Afinación'),
  (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', 'Frenos'),
  (:'org_a', :'contact_beto', :'pipeline_a', :'stage_a_new', 'De Beto');
select id as lead_afinacion from public.leads where title = 'Afinación' \gset
select id as lead_frenos from public.leads where title = 'Frenos' \gset
select id as lead_beto from public.leads where title = 'De Beto' \gset
insert into public.activities (organization_id, lead_id, type, body) values
  (:'org_a', :'lead_afinacion', 'call', 'Llamada de afinación'),
  (:'org_a', :'lead_frenos', 'note', 'Nota de frenos'),
  (:'org_a', :'lead_beto', 'note', 'Nota de Beto');
update public.leads set stage_id = :'stage_a_contacted' where id = :'lead_afinacion';
select pg_temp.login_as(:'owner_b');
insert into public.activities (organization_id, contact_id, type, body) values (:'org_b', :'contact_carla', 'note', 'Nota de B');

-- ── Combinada y con su oportunidad ──────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.contact_timeline where timeline_contact_id = :'contact_ana'), 4,
  'la línea de Ana junta su nota y las 3 actividades de sus 2 oportunidades');
select results_eq(format($$select coalesce(body, type), lead_id, lead_title from public.contact_timeline
                           where timeline_contact_id = %L order by body nulls first$$, :'contact_ana'),
  format($$values ('stage_change'::text, %L::uuid, 'Afinación'::text),
                  ('Llamada de afinación', %L::uuid, 'Afinación'),
                  ('Nota de Ana', null::uuid, null::text),
                  ('Nota de frenos', %L::uuid, 'Frenos')$$, :'lead_afinacion', :'lead_afinacion', :'lead_frenos'),
  'cada actividad dice de qué oportunidad viene (o ninguna si es del contacto)');
select is((select count(*)::int from public.contact_timeline
           where timeline_contact_id = :'contact_ana' and body = 'Nota de Beto'), 0,
  'no incluye actividades de oportunidades de otro contacto');
select is((select metadata ->> 'to_stage_name' from public.contact_timeline
           where timeline_contact_id = :'contact_ana' and type = 'stage_change'), 'Contactado',
  'los cambios de etapa conservan sus datos');

-- ── Aislamiento ─────────────────────────────────────────────────────────────
select pg_temp.login_as(:'owner_b');
select is((select count(*)::int from public.contact_timeline where organization_id = :'org_a'), 0,
  'owner_b no ve nada de la línea de tiempo de la Org A');
select is((select count(*)::int from public.contact_timeline where timeline_contact_id = :'contact_ana'), 0,
  'ni filtrando por un contacto de A');
select is((select count(*)::int from public.contact_timeline), 1, 'owner_b solo ve la de su negocio');
select pg_temp.login_as(:'outsider');
select is((select count(*)::int from public.contact_timeline), 0, 'outsider ve 0 filas');
select pg_temp.login_anon();
select throws_ok('select * from public.contact_timeline', '42501', null, 'anon no tiene acceso');

-- ── Solo lectura ────────────────────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.contact_timeline (id, organization_id, type) values (gen_random_uuid(), %L, 'note')$$, :'org_a'),
  '55000', null, 'no se escribe a través de la vista (UNION ALL: no es actualizable; además no hay privilegio)');
select throws_ok($$delete from public.contact_timeline$$, '55000', null, 'ni se borra');

-- ── RLS de la papelera ──────────────────────────────────────────────────────
select pg_temp.login_as(:'admin_a');
update public.leads set deleted_at = now() where id = :'lead_frenos';
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.contact_timeline where lead_id = :'lead_frenos'), 0,
  'member_a no ve en la línea del contacto las actividades de una oportunidad en la papelera');
select is((select count(*)::int from public.contact_timeline where timeline_contact_id = :'contact_ana'), 3,
  'y el resto sigue');
select pg_temp.login_as(:'admin_a');
select ok((select lead_deleted_at is not null from public.contact_timeline where lead_id = :'lead_frenos'),
  'admin_a sí la ve, marcada como borrada (la interfaz la omite)');

-- Contacto en la papelera (todas sus oportunidades cerradas): un member no ve sus notas.
update public.leads set stage_id = :'stage_a_won' where contact_id = :'contact_beto';
update public.contacts set deleted_at = now() where id = :'contact_beto';
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.contact_timeline where timeline_contact_id = :'contact_beto' and contact_id is not null), 0,
  'member_a no ve las notas de un contacto en la papelera');
select pg_temp.login_as(:'owner_a');
update public.contacts set deleted_at = null where id = :'contact_beto';

-- ── Las actividades siguen a su oportunidad ─────────────────────────────────
select pg_temp.login_as(:'member_a');
update public.leads set contact_id = :'contact_beto' where id = :'lead_afinacion';
select is((select count(*)::int from public.contact_timeline
           where timeline_contact_id = :'contact_beto' and lead_id = :'lead_afinacion'), 2,
  'si la oportunidad cambia de contacto, su historial aparece en el contacto nuevo');
select is((select count(*)::int from public.contact_timeline
           where timeline_contact_id = :'contact_ana' and lead_id = :'lead_afinacion'), 0,
  'y deja de aparecer en el anterior');

-- ── Estructura ──────────────────────────────────────────────────────────────
select pg_temp.logout();
select ok((select 'security_invoker=true' = any(reloptions) from pg_class where oid = 'public.contact_timeline'::regclass),
  'contact_timeline es security_invoker');
select ok(not has_table_privilege('authenticated', 'public.contact_timeline', 'INSERT')
          and not has_table_privilege('authenticated', 'public.contact_timeline', 'UPDATE')
          and not has_table_privilege('authenticated', 'public.contact_timeline', 'DELETE'),
  'authenticated solo tiene SELECT');
select ok(has_table_privilege('authenticated', 'public.contact_timeline', 'SELECT'), 'authenticated puede leerla');
select ok(not has_table_privilege('anon', 'public.contact_timeline', 'SELECT'), 'anon no puede leerla');

select * from finish();
rollback;
