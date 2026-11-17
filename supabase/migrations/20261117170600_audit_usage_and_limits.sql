-- Bitácora de auditoría, eventos de uso y límites del plan.
-- docs/DATABASE.md §3.15, §3.16 y §4.3; docs/SECURITY.md §3.

-- ── audit_logs ──────────────────────────────────────────────────────────────
create table public.audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null check (action in ('insert', 'update', 'delete', 'soft_delete', 'restore',
                                         'role_change', 'ownership_transfer', 'invitation_accept')),
  table_name text not null,
  record_id text not null,
  changes jsonb not null default '{}' check (jsonb_typeof(changes) = 'object'),
  created_at timestamptz not null default now()
);

comment on table public.audit_logs is 'Solo inserción, por triggers. Se conserva 12 meses (purga: sesión 9).';

create index audit_logs_org_created_idx on public.audit_logs (organization_id, created_at desc);
create index audit_logs_actor_id_idx on public.audit_logs (actor_id);

alter table public.audit_logs enable row level security;

create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin']));

grant select on public.audit_logs to authenticated;
grant select, insert, update, delete on public.audit_logs to service_role;

-- ── usage_events ────────────────────────────────────────────────────────────
create table public.usage_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  event_type text not null check (event_type in ('contact.created', 'lead.created', 'lead.won', 'member.added', 'task.created')),
  quantity integer not null default 1 check (quantity > 0),
  actor_id uuid references public.profiles (id) on delete set null,
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}' check (jsonb_typeof(metadata) = 'object')
);

create index usage_events_org_type_occurred_idx on public.usage_events (organization_id, event_type, occurred_at);
create index usage_events_actor_id_idx on public.usage_events (actor_id);

alter table public.usage_events enable row level security;

create policy usage_events_select on public.usage_events
  for select to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin']));

grant select on public.usage_events to authenticated;
grant select, insert, update, delete on public.usage_events to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ── Trigger genérico de auditoría ───────────────────────────────────────────
-- security definer: nadie tiene política de inserción en audit_logs, a propósito (no se puede falsificar).
-- Argumentos: columnas que no se guardan en el diff (p. ej. token_hash).
create function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_old jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  v_new jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  v_skip text[] := array['created_at', 'updated_at'] || coalesce(tg_argv::text[], '{}');
  v_org uuid;
  v_action text := lower(tg_op);
  v_changes jsonb := '{}'::jsonb;
  v_key text;
begin
  v_org := case when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid
                else (v_row ->> 'organization_id')::uuid end;

  -- En un borrado en cascada de la organización ya no hay dónde registrar.
  if tg_op = 'DELETE' and not exists (select 1 from public.organizations where id = v_org) then
    return null;
  end if;

  for v_key in select jsonb_object_keys(v_old || v_new) loop
    continue when v_key = any (v_skip);
    if (v_old -> v_key) is distinct from (v_new -> v_key)
       and not (tg_op <> 'UPDATE' and coalesce(v_row -> v_key, 'null'::jsonb) = 'null'::jsonb) then
      v_changes := v_changes || jsonb_build_object(
        v_key, jsonb_build_array(v_old -> v_key, v_new -> v_key));
    end if;
  end loop;

  if tg_op = 'UPDATE' then
    if v_changes = '{}'::jsonb then
      return null;
    end if;
    if tg_table_name = 'organization_members' and v_changes ? 'role' then
      v_action := 'role_change';
    elsif tg_table_name = 'organization_invitations' and v_changes ? 'accepted_at' then
      v_action := 'invitation_accept';
    end if;
  end if;

  insert into public.audit_logs (organization_id, actor_id, action, table_name, record_id, changes)
  values (
    v_org,
    (select auth.uid()),
    v_action,
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'user_id', v_row ->> 'organization_id'),
    v_changes
  );
  return null;
end;
$$;

revoke all on function private.audit_row_change() from public;

create trigger audit_row_change after insert or update or delete on public.organizations
  for each row execute function private.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.organization_members
  for each row execute function private.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.organization_invitations
  for each row execute function private.audit_row_change('token_hash');
create trigger audit_row_change after insert or update or delete on public.organization_settings
  for each row execute function private.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.organization_subscriptions
  for each row execute function private.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.pipelines
  for each row execute function private.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.pipeline_stages
  for each row execute function private.audit_row_change();

-- ── Eventos de uso ──────────────────────────────────────────────────────────
-- security definer por la misma razón que la bitácora. Argumento: el tipo de evento.
create function private.record_usage_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.usage_events (organization_id, event_type, actor_id, metadata)
  values (
    new.organization_id,
    tg_argv[0],
    (select auth.uid()),
    jsonb_build_object('record_id', coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'user_id'))
  );
  return null;
end;
$$;

revoke all on function private.record_usage_event() from public;

create trigger record_usage_event after insert on public.organization_members
  for each row execute function private.record_usage_event('member.added');
create trigger record_usage_event after insert on public.tasks
  for each row execute function private.record_usage_event('task.created');

-- ── Límites del plan ────────────────────────────────────────────────────────
-- security definer: lee organization_subscriptions y plans (un member no puede) y cuenta
-- todas las filas de la organización. Un bloqueo por organización evita rebasar el límite
-- con inserciones simultáneas. Contactos y oportunidades se agregan en sus sesiones.
create function private.enforce_plan_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('cierreflow.plan_limit.' || tg_table_name || '.' || new.organization_id, 0));

  if tg_table_name = 'organization_members' then
    select p.max_members into v_limit
    from public.organization_subscriptions s join public.plans p on p.id = s.plan_id
    where s.organization_id = new.organization_id;
    select count(*) into v_count from public.organization_members where organization_id = new.organization_id;
    if v_limit is not null and v_count >= v_limit then
      raise exception 'Tu plan permite hasta % miembros.', v_limit;
    end if;
  elsif tg_table_name = 'pipelines' then
    select p.max_pipelines into v_limit
    from public.organization_subscriptions s join public.plans p on p.id = s.plan_id
    where s.organization_id = new.organization_id;
    select count(*) into v_count from public.pipelines where organization_id = new.organization_id;
    if v_limit is not null and v_count >= v_limit then
      raise exception 'Tu plan permite hasta % %.', v_limit, case when v_limit = 1 then 'embudo' else 'embudos' end;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.enforce_plan_limits() from public;

create trigger enforce_plan_limits before insert on public.organization_members
  for each row execute function private.enforce_plan_limits();
create trigger enforce_plan_limits before insert on public.pipelines
  for each row execute function private.enforce_plan_limits();
