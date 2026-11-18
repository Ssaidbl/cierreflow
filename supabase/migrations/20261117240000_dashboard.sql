-- Sesión 8: panel de Inicio. docs/DATABASE.md §4.2 y docs/SECURITY.md §3–§4.
--
-- Los números se calculan aquí, en SQL, con las definiciones de CLAUDE.md ("Definiciones de negocio"):
--   - Total de clientes: contactos no borrados.
--   - Oportunidad activa: en una etapa abierta (ni won ni lost) y no borrada.
--   - Oportunidad pendiente: activa, con el próximo seguimiento vencido o sin fecha.
--   - Tarea vencida: estado pending y vencimiento anterior a "ahora".
--   - Venta registrada: oportunidad (no borrada) en una etapa won, con su valor. Una cotización no es venta.
-- Los periodos se cortan en hora de CDMX (America/Mexico_City), con inicio incluido y fin excluido.
--
-- Las tres funciones son SECURITY INVOKER: cada consulta pasa por la RLS de quien llama. Antes de contar,
-- verifican que sea miembro del negocio y, si no, responden 42501 (igual para un negocio ajeno o inventado).

-- Índices para los conteos del panel.
create index leads_org_closed_idx on public.leads (organization_id, closed_at)
  where closed_at is not null and deleted_at is null;
create index activities_org_occurred_idx on public.activities (organization_id, occurred_at desc);

-- ── Resumen ─────────────────────────────────────────────────────────────────
-- p_period: 'this_month' (mes en curso), 'last_month' (mes anterior completo) o 'last_90_days' (hoy y los 89 días
-- anteriores, completos). p_now existe para poder probar los bordes de fecha; la app no lo envía.
create function public.dashboard_summary(
  p_organization_id uuid,
  p_period text default 'this_month',
  p_now timestamptz default now()
)
returns table (
  period_start timestamptz,
  period_end timestamptz,
  total_contacts integer,
  total_leads integer,
  active_leads integer,
  pending_leads integer,
  overdue_tasks integer,
  sales_amount numeric,
  sales_count integer,
  lost_count integer,
  close_rate numeric,
  has_won boolean
)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_tz constant text := 'America/Mexico_City';
  v_local timestamp := p_now at time zone v_tz;
  v_start timestamptz;
  v_end timestamptz;
begin
  if (select auth.uid()) is null or not private.is_org_member(p_organization_id) then
    raise exception 'No tienes acceso a este negocio.' using errcode = '42501';
  end if;

  case p_period
    when 'this_month' then
      v_start := date_trunc('month', v_local) at time zone v_tz;
      v_end := (date_trunc('month', v_local) + interval '1 month') at time zone v_tz;
    when 'last_month' then
      v_start := (date_trunc('month', v_local) - interval '1 month') at time zone v_tz;
      v_end := date_trunc('month', v_local) at time zone v_tz;
    when 'last_90_days' then
      v_start := (date_trunc('day', v_local) - interval '89 days') at time zone v_tz;
      v_end := (date_trunc('day', v_local) + interval '1 day') at time zone v_tz;
    else
      raise exception 'El periodo no es válido.' using errcode = '22023';
  end case;

  return query
  with lead_rows as (
    select l.value, l.closed_at, l.next_follow_up_at, s.stage_type
    from public.leads l
    join public.pipeline_stages s on s.id = l.stage_id and s.pipeline_id = l.pipeline_id
    where l.organization_id = p_organization_id and l.deleted_at is null
  ),
  closed as (
    select
      coalesce(sum(value) filter (where stage_type = 'won'), 0) as amount,
      count(*) filter (where stage_type = 'won')::integer as won,
      count(*) filter (where stage_type = 'lost')::integer as lost
    from lead_rows
    where stage_type in ('won', 'lost') and closed_at >= v_start and closed_at < v_end
  )
  select
    v_start,
    v_end,
    (select count(*)::integer from public.contacts c
     where c.organization_id = p_organization_id and c.deleted_at is null),
    (select count(*)::integer from lead_rows),
    (select count(*)::integer from lead_rows where stage_type = 'open'),
    (select count(*)::integer from lead_rows
     where stage_type = 'open' and (next_follow_up_at is null or next_follow_up_at < p_now)),
    (select count(*)::integer from public.tasks t
     where t.organization_id = p_organization_id and t.status = 'pending' and t.due_at < p_now),
    closed.amount,
    closed.won,
    closed.lost,
    case when closed.won + closed.lost = 0 then null
         else round(closed.won::numeric / (closed.won + closed.lost), 4) end,
    exists (select 1 from lead_rows where stage_type = 'won')
  from closed;
end;
$$;

-- ── Valor del embudo activo por etapa ───────────────────────────────────────
-- Etapas abiertas del embudo por defecto, en su orden, con las oportunidades activas y la suma de su valor.
create function public.dashboard_pipeline_value(p_organization_id uuid)
returns table (
  stage_id uuid,
  stage_name text,
  stage_position integer,
  lead_count integer,
  total_value numeric
)
language plpgsql
stable
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not private.is_org_member(p_organization_id) then
    raise exception 'No tienes acceso a este negocio.' using errcode = '42501';
  end if;

  return query
  select s.id, s.name, s.position, count(l.id)::integer, coalesce(sum(l.value), 0)
  from public.pipelines p
  join public.pipeline_stages s on s.pipeline_id = p.id and s.stage_type = 'open'
  left join public.leads l
    on l.pipeline_id = p.id and l.stage_id = s.id and l.deleted_at is null
  where p.organization_id = p_organization_id and p.is_default
  group by s.id, s.name, s.position
  order by s.position;
end;
$$;

-- ── Actividad reciente ──────────────────────────────────────────────────────
-- Las últimas actividades (notas, llamadas, cambios de etapa…) que quien llama puede ver, con su contacto u
-- oportunidad y su autor. El texto se recorta a 200 caracteres.
create function public.dashboard_recent_activity(p_organization_id uuid, p_limit integer default 8)
returns table (
  id uuid,
  type text,
  body text,
  metadata jsonb,
  occurred_at timestamptz,
  author_name text,
  contact_id uuid,
  contact_name text,
  lead_id uuid,
  lead_title text
)
language plpgsql
stable
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not private.is_org_member(p_organization_id) then
    raise exception 'No tienes acceso a este negocio.' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception 'El límite debe estar entre 1 y 50.' using errcode = '22023';
  end if;

  return query
  select a.id, a.type, left(a.body, 200), a.metadata, a.occurred_at,
         coalesce(nullif(trim(pr.full_name), ''), pr.email),
         a.contact_id, c.display_name, a.lead_id, l.title
  from public.activities a
  left join public.profiles pr on pr.id = a.created_by
  left join public.contacts c on c.organization_id = a.organization_id and c.id = a.contact_id
  left join public.leads l on l.organization_id = a.organization_id and l.id = a.lead_id
  where a.organization_id = p_organization_id
  order by a.occurred_at desc, a.created_at desc
  limit p_limit;
end;
$$;

revoke all on function public.dashboard_summary(uuid, text, timestamptz) from public, anon;
revoke all on function public.dashboard_pipeline_value(uuid) from public, anon;
revoke all on function public.dashboard_recent_activity(uuid, integer) from public, anon;
grant execute on function public.dashboard_summary(uuid, text, timestamptz) to authenticated;
grant execute on function public.dashboard_pipeline_value(uuid) to authenticated;
grant execute on function public.dashboard_recent_activity(uuid, integer) to authenticated;
