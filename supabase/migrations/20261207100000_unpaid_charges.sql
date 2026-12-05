-- Inicio: anticipos sin pagar. Oportunidades abiertas cuyo último cobro ENVIADO al cliente venció o el banco lo
-- rechazó, sin un pago después, para que el negocio le escriba al cliente (wa.me, lo envía la persona).
-- Invoker: cada fila pasa por la RLS de quien consulta (payment_requests, leads y contacts).

create function public.unpaid_charges(p_organization_id uuid)
returns table (
  lead_id uuid,
  lead_title text,
  contact_id uuid,
  contact_name text,
  contact_phone text,
  amount numeric,
  status text,
  expired_at timestamptz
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
  with latest as (
    -- El cobro más reciente que salió hacia el cliente (o sigue en curso) de cada oportunidad.
    select distinct on (r.lead_id) r.lead_id, r.amount, r.status, r.expires_at
    from public.payment_requests r
    where r.organization_id = p_organization_id
      and (r.sent_at is not null or r.status in ('draft', 'sending', 'pending', 'paid'))
    order by r.lead_id, r.created_at desc, r.expires_at desc
  )
  select l.id, l.title, l.contact_id, c.display_name, c.phone, x.amount, x.status, x.expires_at
  from latest x
  join public.leads l on l.organization_id = p_organization_id and l.id = x.lead_id
  left join public.contacts c on c.organization_id = l.organization_id and c.id = l.contact_id
  where x.status in ('expired', 'failed')
    and l.status = 'open' and l.deleted_at is null
    and not exists (select 1 from public.payment_requests p
                    where p.organization_id = p_organization_id and p.lead_id = l.id and p.status = 'paid')
  order by x.expires_at desc
  -- shortcut: solo las 20 más recientes; si un negocio acumula más, agregar paginación.
  limit 20;
end;
$$;

revoke all on function public.unpaid_charges(uuid) from public, anon;
grant execute on function public.unpaid_charges(uuid) to authenticated;

comment on function public.unpaid_charges(uuid) is
  'Inicio: oportunidades abiertas cuyo último cobro enviado venció o fue rechazado, sin pago después (máx. 20).';
