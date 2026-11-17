-- Organizaciones, membresías y funciones auxiliares de RLS.
-- docs/DATABASE.md §3.3, §3.4, §4.1 y docs/SECURITY.md §3, §4.

-- ── organizations ───────────────────────────────────────────────────────────
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120 and name = trim(name)),
  legal_name text check (char_length(legal_name) <= 200),
  tax_id text check (tax_id ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$'),
  business_email text check (char_length(business_email) <= 254 and business_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  business_phone text check (business_phone ~ '^\+[1-9][0-9]{7,14}$'),
  address_line text check (char_length(address_line) <= 300),
  city text check (char_length(city) <= 100),
  state text check (char_length(state) <= 100),
  postal_code text check (postal_code ~ '^[0-9]{5}$'),
  industry text check (char_length(industry) <= 100),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on column public.organizations.tax_id is 'RFC (persona moral: 3 letras; física: 4).';
comment on column public.organizations.business_phone is 'E.164, p. ej. +525512345678.';

create index organizations_created_by_idx on public.organizations (created_by);

alter table public.organizations enable row level security;

create trigger set_updated_at before update on public.organizations
  for each row execute function private.set_updated_at();
create trigger prevent_immutable_changes before update on public.organizations
  for each row execute function private.prevent_immutable_changes('id', 'created_by', 'created_at');

-- ── organization_members ────────────────────────────────────────────────────
create table public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  invited_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, user_id),
  -- Máximo un owner por organización. Se comprueba al final de cada sentencia, para que
  -- transfer_ownership intercambie los roles en un solo UPDATE (decisión del usuario, 2026-11-17).
  constraint organization_members_one_owner
    exclude using btree (organization_id with =) where (role = 'owner')
    deferrable initially immediate
);

create index organization_members_user_id_idx on public.organization_members (user_id);
create index organization_members_invited_by_idx on public.organization_members (invited_by);

alter table public.organization_members enable row level security;

create trigger set_updated_at before update on public.organization_members
  for each row execute function private.set_updated_at();
create trigger prevent_immutable_changes before update on public.organization_members
  for each row execute function private.prevent_immutable_changes('organization_id', 'user_id', 'invited_by', 'created_at');

-- Mínimo un owner: al terminar un UPDATE o DELETE, toda organización que siga existiendo
-- debe conservar a su owner. Por sentencia (con tabla de transición) para no depender del orden
-- de las filas. security definer: el owner que intenta salir ya no vería su organización con RLS
-- (docs/SECURITY.md §3). En un borrado en cascada de la organización no aplica.
create function private.ensure_owner_remains()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from (select distinct organization_id from old_rows) as changed
    join public.organizations o on o.id = changed.organization_id
    where not exists (
      select 1 from public.organization_members m
      where m.organization_id = changed.organization_id and m.role = 'owner'
    )
  ) then
    raise exception 'El negocio debe tener un propietario. Transfiere la propiedad antes de quitarlo o cambiar su rol.';
  end if;
  return null;
end;
$$;

revoke all on function private.ensure_owner_remains() from public;

create trigger ensure_owner_remains_after_delete after delete on public.organization_members
  referencing old table as old_rows
  for each statement execute function private.ensure_owner_remains();
create trigger ensure_owner_remains_after_update after update on public.organization_members
  referencing old table as old_rows
  for each statement execute function private.ensure_owner_remains();

-- ── Funciones auxiliares de RLS ─────────────────────────────────────────────
-- security definer para leer organization_members sin volver a disparar su propia RLS
-- (evita recursión). Solo responden sobre el usuario actual.
create function private.is_org_member(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = p_organization_id
      and m.user_id = (select auth.uid())
  );
$$;

create function private.has_org_role(p_organization_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = p_organization_id
      and m.user_id = (select auth.uid())
      and m.role = any (p_roles)
  );
$$;

create function private.shares_org_with(p_other_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members mine
    join public.organization_members theirs on theirs.organization_id = mine.organization_id
    where mine.user_id = (select auth.uid())
      and theirs.user_id = p_other_user
  );
$$;

revoke all on function private.is_org_member(uuid) from public;
revoke all on function private.has_org_role(uuid, text[]) from public;
revoke all on function private.shares_org_with(uuid) from public;
grant execute on function private.is_org_member(uuid) to authenticated;
grant execute on function private.has_org_role(uuid, text[]) to authenticated;
grant execute on function private.shares_org_with(uuid) to authenticated;

-- ── Políticas ───────────────────────────────────────────────────────────────
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or private.shares_org_with(id));
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy organizations_select on public.organizations
  for select to authenticated
  using (private.is_org_member(id));
-- insert: solo con la RPC create_organization. delete: no en el MVP.
create policy organizations_update on public.organizations
  for update to authenticated
  using (private.has_org_role(id, array['owner', 'admin']))
  with check (private.has_org_role(id, array['owner', 'admin']));

create policy organization_members_select on public.organization_members
  for select to authenticated
  using (private.is_org_member(organization_id));
-- insert: create_organization / accept_invitation. update: change_member_role / transfer_ownership.
-- delete: el owner quita admins y members; un admin solo members; cualquiera puede salir
-- (decisión del usuario, 2026-11-17). El owner nunca sale: lo impide ensure_owner_remains.
create policy organization_members_delete on public.organization_members
  for delete to authenticated
  using (
    private.has_org_role(organization_id, array['owner'])
    or (role = 'member' and private.has_org_role(organization_id, array['admin']))
    or user_id = (select auth.uid())
  );

-- ── Privilegios ─────────────────────────────────────────────────────────────
grant select on public.organizations to authenticated;
grant update (name, legal_name, tax_id, business_email, business_phone, address_line, city, state, postal_code, industry)
  on public.organizations to authenticated;
grant select, delete on public.organization_members to authenticated;

grant select, insert, update, delete on public.organizations to service_role;
grant select, insert, update, delete on public.organization_members to service_role;
