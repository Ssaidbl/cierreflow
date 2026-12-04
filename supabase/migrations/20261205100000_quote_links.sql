-- Liga pública de la cotización: el negocio comparte una liga con su cliente, que ve el servicio, el total y el
-- anticipo, y lo paga con CoDi (Hackatón México 2026). docs/DATABASE.md §3.24, docs/SECURITY.md §4.
-- Pruebas: supabase/tests/database/998_quote_links.test.sql.
--
-- Decisiones del usuario (2026-12-04): la liga muestra lo que ya existe (negocio, servicio, total más IVA y
-- anticipo); el cliente paga con una solicitud a SU celular registrado por el negocio, o con un QR; la liga dura
-- 7 días y se puede cancelar.
--
-- Seguridad:
--   - La base guarda solo el sha256 del token (como organization_invitations). El token en claro se devuelve una
--     vez, al crearla. Ningún rol de la API lee el hash.
--   - anon NO tiene acceso: la página pública llama al Worker, que busca la liga con la llave secreta.
--   - El anticipo y la vigencia no se cambian; para otro monto se genera otra liga (cancela la anterior).

create table public.quote_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  -- MXN. Lo que el cliente paga desde la liga.
  deposit_amount numeric(14, 2) not null check (deposit_amount > 0 and deposit_amount <= 1000000),
  expires_at timestamptz not null default (now() + interval '7 days'),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete set null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  constraint quote_links_lead_fk foreign key (organization_id, lead_id)
    references public.leads (organization_id, id) on delete cascade
);

comment on table public.quote_links is
  'Ligas públicas de la cotización de una oportunidad. Solo se guarda el sha256 del token. La página pública la '
  'lee el Worker con la llave secreta; anon no tiene acceso.';

-- Una liga abierta (no cancelada) por oportunidad. Una vencida sigue "abierta" hasta que create_quote_link la cancela.
create unique index quote_links_one_open_idx on public.quote_links (lead_id) where revoked_at is null;
create index quote_links_org_lead_idx on public.quote_links (organization_id, lead_id, created_at desc);
create index quote_links_created_by_idx on public.quote_links (created_by);
create index quote_links_revoked_by_idx on public.quote_links (revoked_by);

alter table public.quote_links enable row level security;

-- Al crear: oportunidad abierta y anticipo no mayor que su valor. Al actualizar: solo se cancela, una vez.
-- invoker: lee leads con la RLS de quien escribe; si no la ve, decide la política (sin revelar nada).
create function private.check_quote_link()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_lead public.leads;
begin
  if tg_op = 'INSERT' then
    select * into v_lead from public.leads l
    where l.organization_id = new.organization_id and l.id = new.lead_id;
    if not found then
      return new;
    end if;
    if v_lead.status <> 'open' or v_lead.deleted_at is not null then
      raise exception 'Solo se puede compartir la cotización de una oportunidad abierta.';
    end if;
    if new.deposit_amount > v_lead.value then
      raise exception 'El anticipo no puede ser mayor que el valor de la oportunidad.';
    end if;
    new.revoked_at := null;
    new.revoked_by := null;
    return new;
  end if;

  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception 'Una liga cancelada no se puede volver a activar.';
  end if;
  if old.revoked_at is null and new.revoked_at is not null then
    new.revoked_at := now();
    new.revoked_by := (select auth.uid());
  else
    new.revoked_by := old.revoked_by;
  end if;
  return new;
end;
$$;

revoke all on function private.check_quote_link() from public, anon, authenticated;

create trigger check_quote_link before insert or update on public.quote_links
  for each row execute function private.check_quote_link();
create trigger prevent_immutable_changes before update on public.quote_links
  for each row execute function private.prevent_immutable_changes(
    'id', 'organization_id', 'lead_id', 'token_hash', 'deposit_amount', 'expires_at', 'created_by', 'created_at');

create policy quote_links_select on public.quote_links
  for select to authenticated
  using (
    private.is_org_member(organization_id)
    and exists (select 1 from public.leads l
                where l.organization_id = quote_links.organization_id and l.id = quote_links.lead_id)
  );
create policy quote_links_insert on public.quote_links
  for insert to authenticated
  with check (
    private.is_org_member(organization_id)
    and created_by = (select auth.uid())
    and exists (select 1 from public.leads l
                where l.organization_id = quote_links.organization_id and l.id = quote_links.lead_id
                  and l.deleted_at is null)
  );
create policy quote_links_update on public.quote_links
  for update to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
-- Sin DELETE: las ligas quedan como historial y se borran con la oportunidad.

-- Sin token_hash en el SELECT. El INSERT incluye token_hash porque create_quote_link es invoker; quien lo
-- inserte a mano elige el token de una liga de SU negocio (no abre nada de otro negocio).
grant select (id, organization_id, lead_id, deposit_amount, expires_at, revoked_at, revoked_by, created_by, created_at)
  on public.quote_links to authenticated;
grant insert (organization_id, lead_id, token_hash, deposit_amount) on public.quote_links to authenticated;
grant update (revoked_at) on public.quote_links to authenticated;
grant select, insert, update, delete on public.quote_links to service_role;

-- ── Generar la liga ─────────────────────────────────────────────────────────
-- invoker: busca la oportunidad con la RLS de quien llama (ajena o inexistente: el mismo 42501), cancela la liga
-- abierta anterior e inserta la nueva. Devuelve el token en claro: es la única vez que existe fuera del navegador.
create function public.create_quote_link(p_lead_id uuid, p_deposit_amount numeric)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_org uuid;
  v_token text;
begin
  select l.organization_id into v_org from public.leads l where l.id = p_lead_id and l.deleted_at is null;
  if v_org is null or not private.is_org_member(v_org) then
    raise exception 'No encontramos esa oportunidad.' using errcode = '42501';
  end if;
  if p_deposit_amount is null or p_deposit_amount <= 0 then
    raise exception 'Escribe un anticipo mayor que cero.' using errcode = '22023';
  end if;

  update public.quote_links set revoked_at = now()
  where organization_id = v_org and lead_id = p_lead_id and revoked_at is null;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.quote_links (organization_id, lead_id, token_hash, deposit_amount)
  values (v_org, p_lead_id, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), round(p_deposit_amount, 2));
  return v_token;
end;
$$;

comment on function public.create_quote_link(uuid, numeric) is
  'Genera la liga pública de la cotización (cancela la anterior) y devuelve su token una sola vez.';

revoke all on function public.create_quote_link(uuid, numeric) from public, anon;
grant execute on function public.create_quote_link(uuid, numeric) to authenticated;

-- ── Cobros pedidos desde la liga ────────────────────────────────────────────
-- Los pone el Worker (llave secreta) cuando el cliente paga desde la liga. La API no los escribe.
alter table public.payment_requests add column quote_link_id uuid;
alter table public.payment_requests
  add constraint payment_requests_quote_link_fk foreign key (organization_id, quote_link_id)
    references public.quote_links (organization_id, id);
-- Sin acción al borrar: una liga solo se borra junto con su oportunidad, que en la misma sentencia borra sus cobros
-- (las dos FK hacia leads son "on delete cascade"). "set null" chocaría con prevent_immutable_changes.
create index payment_requests_quote_link_idx on public.payment_requests (quote_link_id, created_at desc)
  where quote_link_id is not null;

comment on column public.payment_requests.quote_link_id is
  'Liga pública desde la que el cliente pidió el cobro (la pone el Worker). Nula si lo preparó el negocio.';

drop trigger prevent_immutable_changes on public.payment_requests;
create trigger prevent_immutable_changes before update on public.payment_requests
  for each row execute function private.prevent_immutable_changes(
    'id', 'organization_id', 'lead_id', 'provider', 'method', 'amount', 'quote_link_id', 'created_by', 'created_at');
