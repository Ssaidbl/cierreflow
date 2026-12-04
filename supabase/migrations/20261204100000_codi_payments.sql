-- Cobro del anticipo de una oportunidad con CoDi, por el API de pey (Hackatón México 2026).
-- docs/DATABASE.md §3.23, docs/SECURITY.md §4, docs/INTEGRATIONS.md §2.7. Pruebas: supabase/tests/database/997_payments.test.sql.
--
-- Quién escribe qué:
--   - El navegador (RLS) solo PREPARA el cobro: inserta un borrador (negocio, oportunidad, método y monto) y puede
--     cancelarlo mientras siga siendo borrador. No tiene UPDATE sobre ninguna columna.
--   - El Worker, con la llave secreta, lo envía a pey (draft → sending → pending | failed) y, cuando llega el aviso
--     firmado del banco, llama a apply_pey_payment. Nadie más marca nada como pagado (mismo criterio que
--     organization_subscriptions, pgTAP 950).
--   - pg_cron marca como vencidas las solicitudes que pasaron de su vigencia.

-- ── payment_requests (solicitudes de cobro) ─────────────────────────────────
create table public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null,
  provider text not null default 'pey' check (provider = 'pey'),
  -- push: solicitud de pago al celular del cliente. qr: código que el cliente escanea.
  method text not null check (method in ('push', 'qr')),
  -- MXN. El tope de CoDi por el API de pey es 1,000,000; el Worker aplica además su propio tope configurable.
  amount numeric(14, 2) not null check (amount > 0 and amount <= 1000000),
  status text not null default 'draft'
    check (status in ('draft', 'sending', 'pending', 'paid', 'expired', 'failed')),
  -- Borrador: 10 minutos para confirmarlo. Al enviarlo, el Worker pone la vigencia que le dio a pey.
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  sent_at timestamptz,
  paid_at timestamptz,
  -- Id que devolvió pey: transactionId (push) o id del QR. Nunca datos bancarios.
  provider_reference text check (char_length(provider_reference) <= 100),
  -- Imagen PNG en base64 del QR que devuelve pey (solo método qr).
  qr_image text check (char_length(qr_image) <= 200000),
  -- Tipo de error de pey cuando no aceptó la solicitud (p. ej. INVALID_STATE). Sin datos personales.
  failure_code text check (char_length(failure_code) <= 100),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  constraint payment_requests_lead_fk foreign key (organization_id, lead_id)
    references public.leads (organization_id, id) on delete cascade,
  constraint payment_requests_paid_check check ((status = 'paid') = (paid_at is not null))
);

comment on table public.payment_requests is
  'Solicitudes de cobro del anticipo de una oportunidad con CoDi (pey). El navegador solo crea y cancela '
  'borradores; el Worker (llave secreta) las envía y las marca como pagadas con apply_pey_payment.';

-- Sin cobro doble: una oportunidad tiene, como mucho, una solicitud en curso.
create unique index payment_requests_one_active_idx on public.payment_requests (lead_id)
  where status in ('draft', 'sending', 'pending');
create index payment_requests_org_lead_idx on public.payment_requests (organization_id, lead_id, created_at desc);
create index payment_requests_expiry_idx on public.payment_requests (expires_at)
  where status in ('draft', 'sending', 'pending');
create index payment_requests_created_by_idx on public.payment_requests (created_by);

alter table public.payment_requests enable row level security;

-- Oportunidad activa y anticipo no mayor que su valor. invoker: lee leads con la RLS de quien escribe; si no la
-- ve, no dice nada y decide la política de insert (sin revelar el valor de una oportunidad ajena).
create function private.check_payment_request()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_lead public.leads;
begin
  select * into v_lead from public.leads l
  where l.organization_id = new.organization_id and l.id = new.lead_id;
  if not found then
    return new;
  end if;
  if v_lead.status <> 'open' or v_lead.deleted_at is not null then
    raise exception 'Solo se puede cobrar el anticipo de una oportunidad abierta.';
  end if;
  if new.amount > v_lead.value then
    raise exception 'El anticipo no puede ser mayor que el valor de la oportunidad.';
  end if;
  return new;
end;
$$;

revoke all on function private.check_payment_request() from public, anon, authenticated;

create trigger check_payment_request before insert on public.payment_requests
  for each row execute function private.check_payment_request();
create trigger set_updated_at before update on public.payment_requests
  for each row execute function private.set_updated_at();
-- Ni con la llave secreta cambian el negocio, la oportunidad, el método o el monto de una solicitud.
create trigger prevent_immutable_changes before update on public.payment_requests
  for each row execute function private.prevent_immutable_changes(
    'id', 'organization_id', 'lead_id', 'provider', 'method', 'amount', 'created_by', 'created_at');

-- La oportunidad debe ser visible para quien consulta (la subconsulta pasa por la RLS de leads).
create policy payment_requests_select on public.payment_requests
  for select to authenticated
  using (
    private.is_org_member(organization_id)
    and exists (select 1 from public.leads l
                where l.organization_id = payment_requests.organization_id and l.id = payment_requests.lead_id)
  );
create policy payment_requests_insert on public.payment_requests
  for insert to authenticated
  with check (
    private.is_org_member(organization_id)
    and created_by = (select auth.uid())
    and status = 'draft'
    and exists (select 1 from public.leads l
                where l.organization_id = payment_requests.organization_id and l.id = payment_requests.lead_id
                  and l.deleted_at is null)
  );
-- Cancelar: solo un borrador que todavía no se envía al banco.
create policy payment_requests_delete on public.payment_requests
  for delete to authenticated
  using (private.is_org_member(organization_id) and status = 'draft');
-- Sin política de UPDATE ni privilegio: el estado solo lo cambia el Worker.

grant select, delete on public.payment_requests to authenticated;
grant insert (organization_id, lead_id, method, amount) on public.payment_requests to authenticated;
grant select, insert, update, delete on public.payment_requests to service_role;

-- ── payments (pagos confirmados por el banco) ───────────────────────────────
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null,
  payment_request_id uuid not null,
  provider text not null default 'pey' check (provider = 'pey'),
  -- transactionId del aviso de pey. Un QR pagado dos veces manda dos transacciones distintas.
  provider_transaction_id text not null check (char_length(provider_transaction_id) between 1 and 100),
  amount numeric(14, 2) not null check (amount > 0),
  paid_at timestamptz not null,
  -- Clave de rastreo de la transferencia (para aclaraciones con el banco). Nunca la CLABE.
  tracking_key text check (char_length(tracking_key) <= 60),
  created_at timestamptz not null default now(),
  unique (provider, provider_transaction_id),
  constraint payments_request_fk foreign key (organization_id, payment_request_id)
    references public.payment_requests (organization_id, id) on delete cascade,
  constraint payments_lead_fk foreign key (organization_id, lead_id)
    references public.leads (organization_id, id) on delete cascade
);

comment on table public.payments is
  'Pagos confirmados por un aviso firmado de pey. Solo los escribe apply_pey_payment (llave secreta). '
  'El dinero va directo a la cuenta del negocio; CierreFlow solo registra el resultado.';

create index payments_org_lead_idx on public.payments (organization_id, lead_id, paid_at desc);
create index payments_org_request_idx on public.payments (organization_id, payment_request_id);

alter table public.payments enable row level security;

create policy payments_select on public.payments
  for select to authenticated
  using (
    private.is_org_member(organization_id)
    and exists (select 1 from public.leads l
                where l.organization_id = payments.organization_id and l.id = payments.lead_id)
  );

grant select on public.payments to authenticated;
grant select, insert, update, delete on public.payments to service_role;

-- ── payment_webhook_events (avisos del proveedor, para no procesar dos veces) ─
-- Solo se guarda un aviso DESPUÉS de ligarlo con su solicitud, así que organization_id nunca es nulo (cierra el
-- pendiente de docs/ROADMAP.md fase 4 sin la excepción a la regla de CLAUDE.md). Sin el cuerpo del aviso.
create table public.payment_webhook_events (
  id bigint generated always as identity primary key,
  provider text not null default 'pey' check (provider = 'pey'),
  -- Cabecera webhook-id (Standard Webhooks): la llave de idempotencia del proveedor.
  event_id text not null check (char_length(event_id) between 1 and 200),
  event_type text not null check (char_length(event_type) between 1 and 100),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  payment_request_id uuid not null,
  status text not null default 'processed' check (status in ('processed', 'ignored')),
  detail text check (char_length(detail) <= 100),
  received_at timestamptz not null default now(),
  unique (provider, event_id),
  constraint payment_webhook_events_request_fk foreign key (organization_id, payment_request_id)
    references public.payment_requests (organization_id, id) on delete cascade
);

comment on table public.payment_webhook_events is
  'Avisos de pey ya vistos (unique provider + event_id). RLS sin políticas y sin privilegios para la API: solo '
  'el Worker, con la llave secreta.';

create index payment_webhook_events_request_idx on public.payment_webhook_events (organization_id, payment_request_id);

alter table public.payment_webhook_events enable row level security;

grant select, insert, update, delete on public.payment_webhook_events to service_role;

-- ── activities: tipo `payment` ──────────────────────────────────────────────
-- Igual que stage_change: solo lo escribe la base (apply_pey_payment), nadie lo inserta, edita ni borra a mano.
alter table public.activities drop constraint activities_type_check;
alter table public.activities add constraint activities_type_check
  check (type in ('note', 'call', 'email', 'meeting', 'whatsapp', 'visit', 'stage_change', 'payment'));

alter table public.activities drop constraint activities_metadata_shape_check;
alter table public.activities add constraint activities_metadata_shape_check check (
  type in ('stage_change', 'payment')
  or metadata = '{}'::jsonb
  or (type = 'whatsapp'
      and coalesce(metadata ->> 'via', '') = 'wa_link'
      and (metadata - 'via' - 'template_name') = '{}'::jsonb
      and (not metadata ? 'template_name'
           or (jsonb_typeof(metadata -> 'template_name') = 'string'
               and char_length(metadata ->> 'template_name') between 1 and 60)))
);

comment on column public.activities.type is
  'whatsapp = registro manual, sin integración. stage_change solo lo crea un trigger. payment solo lo crea '
  'apply_pey_payment cuando el banco confirma un pago.';

drop policy activities_insert on public.activities;
create policy activities_insert on public.activities
  for insert to authenticated
  with check (
    private.is_org_member(organization_id)
    and created_by = (select auth.uid())
    and type not in ('stage_change', 'payment')
    and (contact_id is null or exists (
      select 1 from public.contacts c
      where c.organization_id = activities.organization_id and c.id = activities.contact_id
        and c.deleted_at is null))
    and (lead_id is null or exists (
      select 1 from public.leads l
      where l.organization_id = activities.organization_id and l.id = activities.lead_id
        and l.deleted_at is null))
  );
drop policy activities_update on public.activities;
create policy activities_update on public.activities
  for update to authenticated
  using (private.is_org_member(organization_id) and created_by = (select auth.uid())
         and type not in ('stage_change', 'payment'))
  with check (private.is_org_member(organization_id) and created_by = (select auth.uid())
              and type not in ('stage_change', 'payment'));
drop policy activities_delete on public.activities;
create policy activities_delete on public.activities
  for delete to authenticated
  using (
    private.is_org_member(organization_id)
    and type not in ('stage_change', 'payment')
    and (created_by = (select auth.uid()) or private.has_org_role(organization_id, array['owner', 'admin']))
  );

-- ── Aplicar un pago confirmado ──────────────────────────────────────────────
-- La llama el Worker después de verificar la firma del aviso. invoker: solo service_role tiene EXECUTE y ese rol
-- ya se salta la RLS, así que no necesita security definer. Todo ocurre en una transacción: si algo falla, no
-- queda ni el aviso registrado y el reintento de pey lo vuelve a procesar completo.
--
-- Devuelve: 'applied' | 'duplicate' | 'unknown_request' | 'ignored'.
create function public.apply_pey_payment(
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
    v_request.organization_id, v_request.lead_id, 'payment', 'Anticipo recibido con CoDi.',
    least(p_paid_at, now()),
    jsonb_build_object('amount', to_char(p_amount, 'FM999999999990.00'), 'method', v_request.method,
                       'payment_id', v_payment, 'payment_request_id', v_request.id),
    null
  );

  -- Solo el primer pago de la solicitud la marca como pagada y mueve la oportunidad. Un pago tardío de una
  -- solicitud vencida o fallida también cuenta: el dinero llegó.
  if v_request.status <> 'paid' then
    update public.payment_requests set status = 'paid', paid_at = p_paid_at where id = v_request.id;

    -- A «Autorizado», si el embudo la tiene, es una etapa abierta y está más adelante. Nunca a Ganado: un
    -- anticipo no es una venta registrada (CLAUDE.md, definiciones de negocio).
    select * into v_lead from public.leads l where l.id = v_request.lead_id for update;
    if v_lead.status = 'open' and v_lead.deleted_at is null then
      select s.id into v_target
      from public.pipeline_stages s
      join public.pipeline_stages cur on cur.id = v_lead.stage_id
      where s.pipeline_id = v_lead.pipeline_id and s.stage_type = 'open'
        and lower(s.name) = 'autorizado' and s.position > cur.position;
      if v_target is not null then
        update public.leads set stage_id = v_target where id = v_lead.id;
      end if;
    end if;
  end if;

  return 'applied';
end;
$$;

comment on function public.apply_pey_payment(text, text, uuid, uuid, text, numeric, timestamptz, text) is
  'Registra un pago confirmado por pey una sola vez: aviso, pago, solicitud pagada, actividad y cambio de etapa. '
  'Solo service_role (el Worker, tras verificar la firma del aviso).';

revoke all on function public.apply_pey_payment(text, text, uuid, uuid, text, numeric, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.apply_pey_payment(text, text, uuid, uuid, text, numeric, timestamptz, text)
  to service_role;

-- El trigger prepare_lead_row (invoker) llama a private.is_org_member al cambiar la etapa. service_role no tenía
-- EXECUTE (nunca había movido una oportunidad). La función solo responde si auth.uid() es miembro: con la llave
-- secreta no hay usuario y devuelve false, así que no abre nada.
grant execute on function private.is_org_member(uuid) to service_role;

-- ── Solicitudes vencidas ────────────────────────────────────────────────────
-- Mismo mecanismo que las purgas (20261118210000): invoker, la ejecuta pg_cron como postgres, nadie más.
create function private.expire_payment_requests(p_now timestamptz default now())
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_expired integer;
begin
  update public.payment_requests set status = 'expired'
  where status in ('draft', 'sending', 'pending') and expires_at < p_now;
  get diagnostics v_expired = row_count;
  return v_expired;
end;
$$;

comment on function private.expire_payment_requests(timestamptz) is
  'Marca como vencidas las solicitudes de cobro que pasaron de su vigencia. La ejecuta pg_cron cada minuto.';

revoke all on function private.expire_payment_requests(timestamptz) from public, anon, authenticated;

select cron.schedule('cierreflow-expire-payment-requests', '* * * * *', 'select private.expire_payment_requests()');
