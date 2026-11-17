-- Configuración, suscripción e invitaciones de cada organización.
-- docs/DATABASE.md §3.5, §3.6 y §3.14.

-- ── organization_settings ───────────────────────────────────────────────────
create table public.organization_settings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  timezone text not null default 'America/Mexico_City',
  locale text not null default 'es-MX' check (locale in ('es-MX')),
  currency char(3) not null default 'MXN' check (currency = 'MXN'),
  follow_up_default_days smallint not null default 3 check (follow_up_default_days between 0 and 365),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.organization_settings enable row level security;

-- Un check no puede consultar tablas: la zona horaria se valida con un trigger.
create function private.validate_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'La zona horaria "%" no existe.', new.timezone
      using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function private.validate_timezone() from public;

create trigger validate_timezone before insert or update of timezone on public.organization_settings
  for each row execute function private.validate_timezone();
create trigger set_updated_at before update on public.organization_settings
  for each row execute function private.set_updated_at();
create trigger prevent_immutable_changes before update on public.organization_settings
  for each row execute function private.prevent_immutable_changes('organization_id', 'created_at');

create policy organization_settings_select on public.organization_settings
  for select to authenticated
  using (private.is_org_member(organization_id));
create policy organization_settings_update on public.organization_settings
  for update to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin']))
  with check (private.has_org_role(organization_id, array['owner', 'admin']));

grant select on public.organization_settings to authenticated;
grant update (timezone, follow_up_default_days) on public.organization_settings to authenticated;
grant select, insert, update, delete on public.organization_settings to service_role;

-- ── organization_subscriptions ──────────────────────────────────────────────
create table public.organization_subscriptions (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  plan_id uuid not null references public.plans (id) on delete restrict,
  status text not null default 'active' check (status in ('trialing', 'active', 'past_due', 'canceled')),
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz,
  cancel_at timestamptz,
  provider text check (provider in ('manual')),
  provider_reference text check (char_length(provider_reference) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index organization_subscriptions_plan_id_idx on public.organization_subscriptions (plan_id);

alter table public.organization_subscriptions enable row level security;

create trigger set_updated_at before update on public.organization_subscriptions
  for each row execute function private.set_updated_at();
create trigger prevent_immutable_changes before update on public.organization_subscriptions
  for each row execute function private.prevent_immutable_changes('organization_id', 'created_at');

-- Solo lectura para Owner/Admin ("Ver el plan y su uso"). Cambiar el plan: Worker con llave secreta (futuro).
create policy organization_subscriptions_select on public.organization_subscriptions
  for select to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin']));

grant select on public.organization_subscriptions to authenticated;
grant select, insert, update, delete on public.organization_subscriptions to service_role;

-- ── organization_invitations ────────────────────────────────────────────────
create table public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (char_length(email) <= 254 and email ~ '^\s*[^@\s]+@[^@\s]+\.[^@\s]+\s*$'),
  email_normalized text generated always as (lower(trim(email))) stored,
  -- Nunca se invita como owner: la propiedad se transfiere.
  role text not null check (role in ('admin', 'member')),
  -- SHA-256 del token; el token en claro solo existe en el enlace.
  token_hash text not null unique,
  invited_by uuid default auth.uid() references public.profiles (id) on delete set null,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  revoked_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (accepted_at is null or revoked_at is null)
);

create unique index organization_invitations_pending_email_key
  on public.organization_invitations (organization_id, email_normalized)
  where accepted_at is null and revoked_at is null;
create index organization_invitations_org_created_idx
  on public.organization_invitations (organization_id, created_at desc);
create index organization_invitations_invited_by_idx on public.organization_invitations (invited_by);
create index organization_invitations_accepted_by_idx on public.organization_invitations (accepted_by);

alter table public.organization_invitations enable row level security;

-- Una invitación aceptada o cancelada ya no cambia (no se puede "des-revocar").
-- Excepción: al borrarse una cuenta, la FK pone null en invited_by / accepted_by.
-- (email_normalized es generada: en un trigger BEFORE todavía no está calculada en NEW).
create function private.protect_invitation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (to_jsonb(new) - 'invited_by' - 'accepted_by' - 'email_normalized')
     = (to_jsonb(old) - 'invited_by' - 'accepted_by' - 'email_normalized')
     and (new.invited_by is not distinct from old.invited_by or new.invited_by is null)
     and (new.accepted_by is not distinct from old.accepted_by or new.accepted_by is null) then
    return new;
  end if;
  if old.accepted_at is not null or old.revoked_at is not null then
    raise exception 'No se puede modificar una invitación aceptada o cancelada.';
  end if;
  return new;
end;
$$;

revoke all on function private.protect_invitation() from public;

create trigger protect_invitation before update on public.organization_invitations
  for each row execute function private.protect_invitation();
create trigger prevent_immutable_changes before update on public.organization_invitations
  for each row execute function private.prevent_immutable_changes(
    'id', 'organization_id', 'email', 'role', 'token_hash', 'invited_by', 'expires_at', 'created_at');

create policy organization_invitations_select on public.organization_invitations
  for select to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin']));
-- El owner invita como admin o member; un admin solo como member (decisión del usuario, 2026-11-17).
create policy organization_invitations_insert on public.organization_invitations
  for insert to authenticated
  with check (
    private.has_org_role(organization_id, array['owner', 'admin'])
    and invited_by = (select auth.uid())
    and (role = 'member' or private.has_org_role(organization_id, array['owner']))
  );
create policy organization_invitations_update on public.organization_invitations
  for update to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin']))
  with check (private.has_org_role(organization_id, array['owner', 'admin']));
create policy organization_invitations_delete on public.organization_invitations
  for delete to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin']));

-- token_hash nunca se devuelve a la interfaz. La vigencia y el estado no se fijan a mano.
grant select (id, organization_id, email, email_normalized, role, invited_by, expires_at, accepted_at,
              revoked_at, accepted_by, created_at)
  on public.organization_invitations to authenticated;
grant insert (organization_id, email, role, token_hash) on public.organization_invitations to authenticated;
grant update (revoked_at) on public.organization_invitations to authenticated;
grant delete on public.organization_invitations to authenticated;
grant select, insert, update, delete on public.organization_invitations to service_role;
