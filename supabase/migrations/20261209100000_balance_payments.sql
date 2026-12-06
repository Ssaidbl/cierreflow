-- Saldo del trabajo desde la liga (tarea 1 del hackatón). Decisiones del dueño (2026-12-05): el saldo se cobra sin
-- IVA (sobre el valor de la oportunidad), solo completo, y al quedar todo pagado la oportunidad pasa sola a Ganado.
--   1. payment_requests.kind: 'deposit' (anticipo, como hasta hoy) o 'balance' (saldo). Solo lo escribe el Worker.
--   2. Un saldo solo se crea después de un pago y por exactamente lo que falta (valor − pagos confirmados).
--   3. apply_pey_payment: al quedar pagado todo (anticipo o saldo), mueve la oportunidad a su etapa Ganado; si no,
--      un anticipo la mueve a «Autorizado» como antes. Una venta registrada sigue siendo una etapa `won`.
--   4. unpaid_charges: un saldo vencido también aparece (antes se escondía si ya había un pago en la oportunidad).

alter table public.payment_requests
  add column kind text not null default 'deposit' check (kind in ('deposit', 'balance'));

comment on column public.payment_requests.kind is
  'deposit: anticipo. balance: saldo (lo que falta del valor). Lo pone el Worker; la API no lo escribe.';

drop trigger prevent_immutable_changes on public.payment_requests;
create trigger prevent_immutable_changes before update on public.payment_requests
  for each row execute function private.prevent_immutable_changes(
    'id', 'organization_id', 'lead_id', 'provider', 'method', 'amount', 'kind', 'quote_link_id', 'created_by',
    'created_at');

create or replace function private.check_payment_request()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_lead public.leads;
  v_paid numeric;
begin
  select * into v_lead from public.leads l
  where l.organization_id = new.organization_id and l.id = new.lead_id;
  if not found then
    return new;
  end if;
  if v_lead.status <> 'open' or v_lead.deleted_at is not null then
    raise exception 'Solo se puede cobrar el anticipo de una oportunidad abierta.';
  end if;
  if new.kind = 'balance' then
    select coalesce(sum(p.amount), 0) into v_paid from public.payments p
    where p.organization_id = new.organization_id and p.lead_id = new.lead_id;
    if v_paid = 0 then
      raise exception 'El saldo se cobra después del anticipo.';
    end if;
    if new.amount is distinct from v_lead.value - v_paid then
      raise exception 'El saldo debe ser exactamente lo que falta por pagar.';
    end if;
  end if;
  if new.amount > v_lead.value then
    raise exception 'El anticipo no puede ser mayor que el valor de la oportunidad.';
  end if;
  return new;
end;
$$;

create or replace function public.apply_pey_payment(
  p_event_id text,
  p_event_type text,
  p_organization_id uuid,
  p_payment_request_id uuid,
  p_transaction_id text,
  p_amount numeric,
  p_paid_at timestamptz,
  p_tracking_key text
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_request public.payment_requests;
  v_lead public.leads;
  v_event bigint;
  v_payment uuid;
  v_target uuid;
  v_paid numeric;
begin
  -- El negocio del aviso debe ser el de la solicitud: un aviso nunca escribe en otro negocio. FOR UPDATE: dos
  -- avisos de la misma solicitud se forman en fila.
  select * into v_request from public.payment_requests r
  where r.id = p_payment_request_id and r.organization_id = p_organization_id
  for update;
  if not found then
    return 'unknown_request';
  end if;

  insert into public.payment_webhook_events (event_id, event_type, organization_id, payment_request_id)
  values (p_event_id, p_event_type, v_request.organization_id, v_request.id)
  on conflict (provider, event_id) do nothing
  returning id into v_event;
  if v_event is null then
    return 'duplicate';
  end if;

  -- Un borrador nunca salió hacia el banco, y el monto de un cobro CoDi lo fija la solicitud: si no coincide,
  -- no se marca nada como pagado y queda para revisión manual.
  if v_request.status = 'draft' or p_amount is distinct from v_request.amount then
    update public.payment_webhook_events
    set status = 'ignored',
        detail = case when v_request.status = 'draft' then 'request_not_sent' else 'amount_mismatch' end
    where id = v_event;
    return 'ignored';
  end if;

  insert into public.payments (organization_id, lead_id, payment_request_id, provider_transaction_id, amount,
                               paid_at, tracking_key)
  values (v_request.organization_id, v_request.lead_id, v_request.id, p_transaction_id, p_amount, p_paid_at,
          left(p_tracking_key, 60))
  on conflict (provider, provider_transaction_id) do nothing
  returning id into v_payment;
  if v_payment is null then
    return 'duplicate';
  end if;

  insert into public.activities (organization_id, lead_id, type, body, occurred_at, metadata, created_by)
  values (
    v_request.organization_id, v_request.lead_id, 'payment',
    case v_request.kind when 'balance' then 'Saldo recibido con CoDi.' else 'Anticipo recibido con CoDi.' end,
    least(p_paid_at, now()),
    jsonb_build_object('amount', to_char(p_amount, 'FM999999999990.00'), 'method', v_request.method,
                       'kind', v_request.kind, 'payment_id', v_payment, 'payment_request_id', v_request.id),
    null
  );

  -- Solo el primer pago de la solicitud la marca como pagada y mueve la oportunidad. Un pago tardío de una
  -- solicitud vencida o fallida también cuenta: el dinero llegó.
  if v_request.status <> 'paid' then
    update public.payment_requests set status = 'paid', paid_at = p_paid_at where id = v_request.id;

    select * into v_lead from public.leads l where l.id = v_request.lead_id for update;
    if v_lead.status = 'open' and v_lead.deleted_at is null then
      select coalesce(sum(p.amount), 0) into v_paid from public.payments p
      where p.organization_id = v_lead.organization_id and p.lead_id = v_lead.id;

      if v_paid >= v_lead.value then
        -- Todo pagado: es una venta registrada. La primera etapa Ganado del embudo.
        select s.id into v_target from public.pipeline_stages s
        where s.pipeline_id = v_lead.pipeline_id and s.stage_type = 'won'
        order by s.position
        limit 1;
      elsif v_request.kind = 'deposit' then
        -- Anticipo: a «Autorizado», si el embudo la tiene, es abierta y está más adelante. Nunca a Ganado.
        select s.id into v_target
        from public.pipeline_stages s
        join public.pipeline_stages cur on cur.id = v_lead.stage_id
        where s.pipeline_id = v_lead.pipeline_id and s.stage_type = 'open'
          and lower(s.name) = 'autorizado' and s.position > cur.position;
      end if;
      if v_target is not null then
        update public.leads set stage_id = v_target where id = v_lead.id;
      end if;
    end if;
  end if;

  return 'applied';
end;
$$;

-- unpaid_charges: el último cobro enviado ya dice si hubo un pago después; la condición "sin ningún pago" escondía
-- los saldos vencidos (la oportunidad ya tenía el anticipo pagado).
create or replace function public.unpaid_charges(p_organization_id uuid)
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
  order by x.expires_at desc
  -- shortcut: solo las 20 más recientes; si un negocio acumula más, agregar paginación.
  limit 20;
end;
$$;
