-- Zona horaria del negocio (auditoría de cumplimiento, 2026-11-18; DATABASE.md §4.2).
-- dashboard_summary cortaba los periodos siempre en la Ciudad de México. Ahora usa
-- organization_settings.timezone, que Owner y Admin eligen en Configuración → Preferencias (ya era editable
-- por ellos desde 20261117170300; el trigger validate_timezone rechaza zonas inexistentes). La interfaz
-- muestra las fechas en esa misma zona (src/lib/datetime.ts). Misma firma, mismos permisos.

create or replace function public.dashboard_summary(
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
  v_tz text;
  v_local timestamp;
  v_start timestamptz;
  v_end timestamptz;
begin
  if (select auth.uid()) is null or not private.is_org_member(p_organization_id) then
    raise exception 'No tienes acceso a este negocio.' using errcode = '42501';
  end if;

  -- Zona del negocio (Configuración → Preferencias). La RLS deja leerla a cualquier miembro.
  select s.timezone into v_tz from public.organization_settings s where s.organization_id = p_organization_id;
  v_tz := coalesce(v_tz, 'America/Mexico_City');
  v_local := p_now at time zone v_tz;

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

comment on function public.dashboard_summary(uuid, text, timestamptz) is
  'Métricas del Inicio. Los periodos se cortan en la zona horaria del negocio (organization_settings.timezone).';
