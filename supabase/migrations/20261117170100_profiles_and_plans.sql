-- Perfiles de usuario y catálogo de planes. docs/DATABASE.md §3.1 y §3.2.

-- ── profiles ────────────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text check (char_length(full_name) <= 120),
  avatar_url text check (char_length(avatar_url) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is 'Datos públicos del usuario (1:1 con auth.users).';

alter table public.profiles enable row level security;

create trigger set_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();
create trigger prevent_immutable_changes before update on public.profiles
  for each row execute function private.prevent_immutable_changes('id', 'created_at');

-- Las políticas de profiles se crean junto con organization_members (necesitan shares_org_with).
grant select on public.profiles to authenticated;
grant update (full_name, avatar_url) on public.profiles to authenticated;
grant select, insert, update, delete on public.profiles to service_role;

-- Crea el perfil al registrarse. security definer: corre en el contexto de Supabase Auth,
-- que no tiene privilegios sobre public.profiles (docs/SECURITY.md §3).
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    left(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 120)
  );
  return new;
end;
$$;

-- Mantiene profiles.email igual a auth.users.email (el usuario no lo edita en profiles).
create function private.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = coalesce(new.email, '') where id = new.id;
  return new;
end;
$$;

revoke all on function private.handle_new_user() from public;
revoke all on function private.sync_profile_email() from public;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();
create trigger on_auth_user_email_updated after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.sync_profile_email();

-- ── plans ───────────────────────────────────────────────────────────────────
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),
  name text not null check (char_length(name) between 1 and 60),
  description text check (char_length(description) <= 500),
  price_monthly numeric(14, 2) not null default 0 check (price_monthly >= 0),
  max_members integer check (max_members > 0),
  max_contacts integer check (max_contacts > 0),
  max_active_leads integer check (max_active_leads > 0),
  max_pipelines integer check (max_pipelines > 0),
  is_active boolean not null default true,
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.plans is 'Catálogo global de planes. null en un límite = ilimitado.';
comment on column public.plans.price_monthly is 'MXN. Si incluye IVA se define cuando haya cobro.';

alter table public.plans enable row level security;

create trigger set_updated_at before update on public.plans
  for each row execute function private.set_updated_at();

create policy plans_select on public.plans
  for select to authenticated
  using (is_active);

grant select on public.plans to authenticated;
grant select, insert, update, delete on public.plans to service_role;

-- El plan free existe en todos los entornos: create_organization lo necesita (decisión del usuario, 2026-11-17).
insert into public.plans (code, name, description, price_monthly, max_members, max_contacts, max_active_leads, max_pipelines, sort_order)
values ('free', 'Gratis', 'Para empezar a ordenar tus ventas.', 0, 3, 500, 200, 1, 0);
