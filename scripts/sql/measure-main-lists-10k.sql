-- Rendimiento de los listados principales con 10,000 contactos, 10,000 oportunidades y 10,000 tareas en un
-- negocio (ROADMAP sesión 9, criterio 2: < 50 ms en local y sin Seq Scan sobre la tabla completa).
-- Solo base LOCAL. Todo ocurre en una transacción que se deshace: no deja datos.
--   docker exec -i supabase_db_cierreflow psql -U postgres -d postgres -X < scripts/sql/measure-main-lists-10k.sql
\set ON_ERROR_STOP 1
begin;
update public.plans set max_contacts = 20000, max_active_leads = 20000 where code = 'free';
select id as org_a from public.organizations where name = 'Taller Demo A' \gset
select id as pipeline_a from public.pipelines where organization_id = :'org_a' \gset
select id as member_a from auth.users where email = 'member.a@example.com' \gset

insert into public.contacts (organization_id, first_name, last_name, email, phone, company_name, source, created_by)
select :'org_a', 'Volumen ' || g, 'Prueba ' || (g % 97), 'volumen' || g || '@example.com',
       '+5256' || lpad(g::text, 8, '0'), 'Empresa ' || (g % 50),
       (array['referral','website','phone','walk_in'])[1 + g % 4], :'member_a'
from generate_series(1, 10000) g;

with stages as (
  select array_agg(s.id order by s.position) as ids from public.pipeline_stages s
  where s.pipeline_id = :'pipeline_a' and s.stage_type = 'open'
), c as (
  select id, row_number() over (order by id) as n from public.contacts
  where organization_id = :'org_a' and first_name like 'Volumen %'
)
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, next_follow_up_at, created_by)
select :'org_a', c.id, :'pipeline_a', stages.ids[1 + (c.n % 4)::int], 'Servicio volumen ' || c.n, 1000,
       now() + ((c.n % 20) - 10) * interval '1 day', :'member_a'
from c cross join stages;

insert into public.tasks (organization_id, title, due_at, priority, created_by)
select :'org_a', 'Tarea volumen ' || g, now() + ((g % 30) - 15) * interval '1 day',
       (array['low','normal','high'])[1 + g % 3], :'member_a'
from generate_series(1, 10000) g;

analyze public.contacts; analyze public.leads; analyze public.tasks; analyze public.activities;

select set_config('request.jwt.claims', json_build_object('sub', :'member_a', 'role', 'authenticated')::text, true);
set local role authenticated;
\echo '-- Calentamiento (la primera vez incluye caché fría; no cuenta)'
\o /dev/null

\echo '== 1. Contactos: primera página (search_contacts, sin término), con conteo'
select count(*) over (), c.id from public.search_contacts(:'org_a', null) c
where c.deleted_at is null order by c.created_at desc, c.id limit 25 \g /dev/null
\echo '== 2. Contactos: búsqueda "prueba 4"'
select count(*) over (), c.id from public.search_contacts(:'org_a', 'prueba 4') c
where c.deleted_at is null order by c.display_name, c.id limit 25 \g /dev/null
\echo '== 3. Oportunidades: lista (search_leads), primera página'
select count(*) over (), l.id from public.search_leads(:'org_a', null) l
where l.deleted_at is null order by l.created_at desc, l.id limit 25 \g /dev/null
\echo '== 4. Oportunidades: tablero (activas y cerradas recientes)'
select l.id from public.lead_list l
where l.organization_id = :'org_a' and l.deleted_at is null
  and (l.status = 'open' or l.closed_at >= now() - interval '30 days') \g /dev/null
\echo '== 5. Tareas: vencidas, primera página'
select count(*) over (), t.id from public.task_list t
where t.organization_id = :'org_a' and t.status = 'pending' and t.due_at < now()
order by t.due_at, t.id limit 25 \g /dev/null
\echo '== 6. Inicio: dashboard_summary'
select * from public.dashboard_summary(:'org_a') \g /dev/null

\o
\timing on
\echo '-- Medición (caché caliente)'

\echo '== 1. Contactos: primera página (search_contacts, sin término), con conteo'
select count(*) over (), c.id from public.search_contacts(:'org_a', null) c
where c.deleted_at is null order by c.created_at desc, c.id limit 25 \g /dev/null
\echo '== 2. Contactos: búsqueda "prueba 4"'
select count(*) over (), c.id from public.search_contacts(:'org_a', 'prueba 4') c
where c.deleted_at is null order by c.display_name, c.id limit 25 \g /dev/null
\echo '== 3. Oportunidades: lista (search_leads), primera página'
select count(*) over (), l.id from public.search_leads(:'org_a', null) l
where l.deleted_at is null order by l.created_at desc, l.id limit 25 \g /dev/null
\echo '== 4. Oportunidades: tablero (activas y cerradas recientes)'
select l.id from public.lead_list l
where l.organization_id = :'org_a' and l.deleted_at is null
  and (l.status = 'open' or l.closed_at >= now() - interval '30 days') \g /dev/null
\echo '== 5. Tareas: vencidas, primera página'
select count(*) over (), t.id from public.task_list t
where t.organization_id = :'org_a' and t.status = 'pending' and t.due_at < now()
order by t.due_at, t.id limit 25 \g /dev/null
\echo '== 6. Inicio: dashboard_summary'
select * from public.dashboard_summary(:'org_a') \g /dev/null

\timing off
\echo '== Planes (¿Seq Scan sobre la tabla completa?)'
explain (costs off)
select c.id from public.contacts c
where c.organization_id = :'org_a' and c.deleted_at is null order by c.created_at desc, c.id limit 25;
explain (costs off)
select t.id from public.task_list t
where t.organization_id = :'org_a' and t.status = 'pending' and t.due_at < now() order by t.due_at, t.id limit 25;
rollback;
