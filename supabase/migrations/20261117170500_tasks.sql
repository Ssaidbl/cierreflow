-- Tareas. docs/DATABASE.md §3.12.
-- Se adelanta a la sesión 2 por decisión del usuario (2026-11-17) para probar sus reglas de borrado.
-- contact_id y lead_id (y task_assignments) se agregan en la sesión 6 con una migración nueva.

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text check (char_length(description) <= 5000),
  due_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'done', 'cancelled')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  completed_at timestamptz,
  completed_by uuid references public.profiles (id) on delete set null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  check ((status = 'done') = (completed_at is not null))
);

comment on column public.tasks.due_at is 'Tarea vencida: status = pending y due_at < now().';

create index tasks_org_status_due_idx on public.tasks (organization_id, status, due_at);
create index tasks_created_by_idx on public.tasks (created_by);
create index tasks_completed_by_idx on public.tasks (completed_by);

alter table public.tasks enable row level security;

-- completed_at / completed_by los pone la base de datos al cambiar el estado.
create function private.set_task_completion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'done' then
    if tg_op = 'INSERT' or old.status is distinct from 'done' then
      new.completed_at := now();
      new.completed_by := (select auth.uid());
    end if;
  else
    new.completed_at := null;
    new.completed_by := null;
  end if;
  return new;
end;
$$;

revoke all on function private.set_task_completion() from public;

create trigger set_task_completion before insert or update of status on public.tasks
  for each row execute function private.set_task_completion();
create trigger set_updated_at before update on public.tasks
  for each row execute function private.set_updated_at();
create trigger prevent_immutable_changes before update on public.tasks
  for each row execute function private.prevent_immutable_changes('id', 'organization_id', 'created_by', 'created_at');

create policy tasks_select on public.tasks
  for select to authenticated
  using (private.is_org_member(organization_id));
create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (private.is_org_member(organization_id) and created_by = (select auth.uid()));
create policy tasks_update on public.tasks
  for update to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
-- Owner y Admin borran cualquier tarea; un member solo las que creó (decisión del usuario, 2026-11-17).
create policy tasks_delete on public.tasks
  for delete to authenticated
  using (
    private.has_org_role(organization_id, array['owner', 'admin'])
    or (created_by = (select auth.uid()) and private.is_org_member(organization_id))
  );

grant select, delete on public.tasks to authenticated;
grant insert (organization_id, title, description, due_at, status, priority) on public.tasks to authenticated;
grant update (title, description, due_at, status, priority) on public.tasks to authenticated;
grant select, insert, update, delete on public.tasks to service_role;
