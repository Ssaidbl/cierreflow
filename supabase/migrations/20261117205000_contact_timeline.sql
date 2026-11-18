-- Línea de tiempo del contacto: sus actividades y las de todas sus oportunidades, con la oportunidad de origen.
-- Decisión del usuario (2026-11-17): se mantiene el modelo (cada actividad es de un contacto o de una
-- oportunidad, activities_target_check) y la ficha del contacto muestra las dos en una sola línea.
--
-- security_invoker: aplica la RLS de activities, leads y contacts de quien consulta (un member no ve el
-- historial de una oportunidad ni de un contacto en la papelera; nadie ve otra organización).
-- UNION ALL en lugar de un JOIN con coalesce: así el filtro por contacto usa los índices de cada rama
-- (activities_org_contact_occurred_idx y leads_org_contact_idx + activities_org_lead_occurred_idx).
-- Las actividades siguen a su oportunidad: si esta cambia de contacto, su historial aparece en el nuevo.
create view public.contact_timeline with (security_invoker = true) as
select
  a.id, a.organization_id, a.contact_id as timeline_contact_id, a.contact_id, a.lead_id,
  null::text as lead_title, null::timestamptz as lead_deleted_at,
  a.type, a.body, a.occurred_at, a.metadata, a.created_by, a.created_at, a.updated_at
from public.activities a
where a.contact_id is not null
union all
select
  a.id, a.organization_id, l.contact_id as timeline_contact_id, a.contact_id, a.lead_id,
  l.title as lead_title, l.deleted_at as lead_deleted_at,
  a.type, a.body, a.occurred_at, a.metadata, a.created_by, a.created_at, a.updated_at
from public.activities a
join public.leads l on l.organization_id = a.organization_id and l.id = a.lead_id;

comment on view public.contact_timeline is
  'Actividades de un contacto y de sus oportunidades (timeline_contact_id). Solo lectura; security_invoker: misma RLS que activities, leads y contacts.';

revoke all on public.contact_timeline from anon, authenticated;
grant select on public.contact_timeline to authenticated, service_role;
