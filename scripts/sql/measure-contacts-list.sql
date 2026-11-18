-- Mide el listado de contactos con 1,000 contactos (ROADMAP sesión 4, criterio 5). Solo base LOCAL.
-- Todo ocurre en una transacción que se deshace: no deja datos.
--   docker exec -i supabase_db_cierreflow psql -U postgres -d postgres -X < scripts/sql/measure-contacts-list.sql
begin;
update public.plans set max_contacts = 2000 where code = 'free';
insert into public.contacts (organization_id, first_name, last_name, email, phone, company_name, source, created_by)
select o.id, 'Volumen ' || g, 'Prueba ' || (g % 97), 'volumen' || g || '@example.com',
       '+5256' || lpad(g::text, 8, '0'), 'Empresa ' || (g % 50),
       (array['referral','website','phone','walk_in'])[1 + g % 4], 'aaaaaaaa-0000-4000-8000-000000000001'
from public.organizations o cross join generate_series(1, 1000) g
where o.name = 'Taller Demo A';
analyze public.contacts;
select id as org_a from public.organizations where name = 'Taller Demo A' \gset

-- Como lo hace PostgREST: rol authenticated con el JWT de member.a (la RLS se evalúa).
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;

\echo '== 1. Primera página, más recientes (con conteo exacto)'
explain (analyze, costs off, summary on)
select c.*, count(*) over () from public.contacts c
where c.organization_id = :'org_a' and c.deleted_at is null
order by c.created_at desc, c.id limit 25 offset 0;

\echo '== 2. Búsqueda por texto, orden por nombre'
explain (analyze, costs off, summary on)
select c.*, count(*) over () from public.contacts c
where c.organization_id = :'org_a' and c.deleted_at is null and c.search_text ilike '%prueba 4%'
order by c.display_name, c.id limit 25 offset 0;

\echo '== 3. Página 10 con filtro de origen'
explain (analyze, costs off, summary on)
select c.*, count(*) over () from public.contacts c
where c.organization_id = :'org_a' and c.deleted_at is null and c.source = 'website'
order by c.created_at desc, c.id limit 25 offset 225;
rollback;
