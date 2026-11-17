-- Embudos y etapas. docs/DATABASE.md §3.8 y §3.9.

-- ── pipelines ───────────────────────────────────────────────────────────────
create table public.pipelines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80 and name = trim(name)),
  -- Solo create_organization lo pone en true; no tiene privilegio de INSERT ni UPDATE.
  is_default boolean not null default false,
  position integer not null default 0 check (position >= 0),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, name)
);

create unique index pipelines_one_default_idx on public.pipelines (organization_id) where is_default;
create index pipelines_org_position_idx on public.pipelines (organization_id, position);
create index pipelines_created_by_idx on public.pipelines (created_by);

alter table public.pipelines enable row level security;

create trigger set_updated_at before update on public.pipelines
  for each row execute function private.set_updated_at();
create trigger prevent_immutable_changes before update on public.pipelines
  for each row execute function private.prevent_immutable_changes('id', 'organization_id', 'is_default', 'created_by', 'created_at');

-- ── pipeline_stages ─────────────────────────────────────────────────────────
create table public.pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  pipeline_id uuid not null,
  name text not null check (char_length(name) between 1 and 60 and name = trim(name)),
  stage_type text not null default 'open' check (stage_type in ('open', 'won', 'lost')),
  position integer not null check (position >= 0),
  color text check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- FK compuesta: la etapa y su embudo son de la misma organización.
  foreign key (organization_id, pipeline_id) references public.pipelines (organization_id, id) on delete cascade,
  unique (organization_id, id),
  unique (pipeline_id, id),
  unique (pipeline_id, name),
  -- Posición única por embudo, comprobada al final de cada sentencia (reordenar con un solo UPDATE).
  constraint pipeline_stages_position_key unique (pipeline_id, position) deferrable initially immediate
);

create unique index pipeline_stages_one_won_idx on public.pipeline_stages (pipeline_id) where stage_type = 'won';
create unique index pipeline_stages_one_lost_idx on public.pipeline_stages (pipeline_id) where stage_type = 'lost';
create index pipeline_stages_org_pipeline_idx on public.pipeline_stages (organization_id, pipeline_id);

alter table public.pipeline_stages enable row level security;

create trigger set_updated_at before update on public.pipeline_stages
  for each row execute function private.set_updated_at();
create trigger prevent_immutable_changes before update on public.pipeline_stages
  for each row execute function private.prevent_immutable_changes('id', 'organization_id', 'pipeline_id', 'stage_type', 'created_at');

-- ── Integridad del embudo ───────────────────────────────────────────────────
-- No se borra el embudo por defecto. No se borran las etapas won/lost ni la última abierta.
-- Si la organización o el embudo ya se están borrando (cascada), no aplica.
create function private.protect_pipeline_integrity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.organizations where id = old.organization_id) then
    return old;
  end if;

  if tg_table_name = 'pipelines' then
    if old.is_default then
      raise exception 'No se puede eliminar el embudo principal.';
    end if;
    return old;
  end if;

  -- pipeline_stages
  if not exists (select 1 from public.pipelines where id = old.pipeline_id) then
    return old;
  end if;
  if old.stage_type in ('won', 'lost') then
    raise exception 'No se puede eliminar la etapa de ventas ganadas ni la de perdidas.';
  end if;
  if not exists (
    select 1 from public.pipeline_stages
    where pipeline_id = old.pipeline_id and stage_type = 'open' and id <> old.id
  ) then
    raise exception 'El embudo debe tener al menos una etapa abierta.';
  end if;
  return old;
end;
$$;

revoke all on function private.protect_pipeline_integrity() from public;

create trigger protect_pipeline_integrity before delete on public.pipelines
  for each row execute function private.protect_pipeline_integrity();
create trigger protect_pipeline_integrity before delete on public.pipeline_stages
  for each row execute function private.protect_pipeline_integrity();

-- ── Políticas ───────────────────────────────────────────────────────────────
create policy pipelines_select on public.pipelines
  for select to authenticated
  using (private.is_org_member(organization_id));
create policy pipelines_insert on public.pipelines
  for insert to authenticated
  with check (
    private.has_org_role(organization_id, array['owner', 'admin'])
    and created_by = (select auth.uid())
  );
create policy pipelines_update on public.pipelines
  for update to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin']))
  with check (private.has_org_role(organization_id, array['owner', 'admin']));
create policy pipelines_delete on public.pipelines
  for delete to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin']));

create policy pipeline_stages_select on public.pipeline_stages
  for select to authenticated
  using (private.is_org_member(organization_id));
-- Las etapas won/lost solo las crea create_organization: a mano solo se agregan etapas abiertas.
create policy pipeline_stages_insert on public.pipeline_stages
  for insert to authenticated
  with check (
    private.has_org_role(organization_id, array['owner', 'admin'])
    and stage_type = 'open'
  );
create policy pipeline_stages_update on public.pipeline_stages
  for update to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin']))
  with check (private.has_org_role(organization_id, array['owner', 'admin']));
create policy pipeline_stages_delete on public.pipeline_stages
  for delete to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin']));

-- ── Privilegios ─────────────────────────────────────────────────────────────
grant select, delete on public.pipelines to authenticated;
grant insert (organization_id, name, position) on public.pipelines to authenticated;
grant update (name, position) on public.pipelines to authenticated;

grant select, delete on public.pipeline_stages to authenticated;
grant insert (organization_id, pipeline_id, name, stage_type, position, color) on public.pipeline_stages to authenticated;
grant update (name, position, color) on public.pipeline_stages to authenticated;

grant select, insert, update, delete on public.pipelines to service_role;
grant select, insert, update, delete on public.pipeline_stages to service_role;
