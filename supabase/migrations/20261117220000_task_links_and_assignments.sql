-- Tareas ligadas a un contacto o a una oportunidad, sus responsables y la vista task_list. Sesión 6.
-- docs/DATABASE.md §3.12 y §3.13; docs/SECURITY.md §4 "tasks" y "task_assignments", §6.
--
-- Decisiones de esta sesión:
--   - Una tarea se liga a un contacto O a una oportunidad (o a nada), igual que activities. El contacto de una
--     oportunidad se obtiene a través de ella (task_list.related_contact_id).
--   - El vínculo se fija al crear la tarea y no se cambia después (sin privilegio de columna y trigger).
--   - Una tarea de algo en la papelera se trata como el resto de su historial: un member no la ve ni la toca;
--     Owner y Admin sí la ven en la tabla, pero task_list la oculta a todos hasta que se restaure.

-- ── tasks: contact_id y lead_id ─────────────────────────────────────────────
alter table public.tasks add column contact_id uuid;
alter table public.tasks add column lead_id uuid;

alter table public.tasks
  add constraint tasks_contact_fk foreign key (organization_id, contact_id)
    references public.contacts (organization_id, id) on delete cascade,
  add constraint tasks_lead_fk foreign key (organization_id, lead_id)
    references public.leads (organization_id, id) on delete cascade,
  add constraint tasks_target_check check (num_nonnulls(contact_id, lead_id) <= 1),
  add constraint tasks_due_at_check check (due_at >= '2000-01-01');

comment on column public.tasks.contact_id is 'Contacto de la tarea (o lead_id, o ninguno). No cambia después de crearla.';
comment on column public.tasks.lead_id is 'Oportunidad de la tarea (o contact_id, o ninguno). No cambia después de crearla.';

create index tasks_org_contact_idx on public.tasks (organization_id, contact_id) where contact_id is not null;
create index tasks_org_lead_idx on public.tasks (organization_id, lead_id) where lead_id is not null;

drop trigger prevent_immutable_changes on public.tasks;
create trigger prevent_immutable_changes before update on public.tasks
  for each row execute function private.prevent_immutable_changes(
    'id', 'organization_id', 'contact_id', 'lead_id', 'created_by', 'created_at');

-- Políticas. Las subconsultas a contacts y leads pasan por su RLS: para un member, el contacto o la
-- oportunidad en la papelera "no existe", así que tampoco ve ni toca sus tareas. Owner y Admin sí las ven.
drop policy tasks_select on public.tasks;
drop policy tasks_insert on public.tasks;
drop policy tasks_update on public.tasks;
drop policy tasks_delete on public.tasks;

create policy tasks_select on public.tasks
  for select to authenticated
  using (
    private.is_org_member(organization_id)
    and (contact_id is null or exists (
      select 1 from public.contacts c where c.organization_id = tasks.organization_id and c.id = tasks.contact_id))
    and (lead_id is null or exists (
      select 1 from public.leads l where l.organization_id = tasks.organization_id and l.id = tasks.lead_id))
  );
-- Nadie crea tareas de algo en la papelera (ni Owner ni Admin).
create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (
    private.is_org_member(organization_id)
    and created_by = (select auth.uid())
    and (contact_id is null or exists (
      select 1 from public.contacts c
      where c.organization_id = tasks.organization_id and c.id = tasks.contact_id and c.deleted_at is null))
    and (lead_id is null or exists (
      select 1 from public.leads l
      where l.organization_id = tasks.organization_id and l.id = tasks.lead_id and l.deleted_at is null))
  );
create policy tasks_update on public.tasks
  for update to authenticated
  using (
    private.is_org_member(organization_id)
    and (contact_id is null or exists (
      select 1 from public.contacts c where c.organization_id = tasks.organization_id and c.id = tasks.contact_id))
    and (lead_id is null or exists (
      select 1 from public.leads l where l.organization_id = tasks.organization_id and l.id = tasks.lead_id))
  )
  with check (private.is_org_member(organization_id));
-- Owner y Admin borran cualquier tarea; un member solo las que creó y puede ver (decisión del usuario, 2026-11-17).
create policy tasks_delete on public.tasks
  for delete to authenticated
  using (
    private.has_org_role(organization_id, array['owner', 'admin'])
    or (
      created_by = (select auth.uid())
      and private.is_org_member(organization_id)
      and (contact_id is null or exists (
        select 1 from public.contacts c where c.organization_id = tasks.organization_id and c.id = tasks.contact_id))
      and (lead_id is null or exists (
        select 1 from public.leads l where l.organization_id = tasks.organization_id and l.id = tasks.lead_id))
    )
  );

grant insert (contact_id, lead_id) on public.tasks to authenticated;

-- ── task_assignments ────────────────────────────────────────────────────────
create table public.task_assignments (
  task_id uuid not null,
  user_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  assigned_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (task_id, user_id),
  -- La tarea y la persona son del MISMO negocio; si la persona sale, deja de ser responsable.
  constraint task_assignments_task_fk foreign key (organization_id, task_id)
    references public.tasks (organization_id, id) on delete cascade,
  constraint task_assignments_member_fk foreign key (organization_id, user_id)
    references public.organization_members (organization_id, user_id) on delete cascade
);

comment on table public.task_assignments is 'Responsables de cada tarea (N:M). Sin UPDATE: para cambiar, se borra y se crea otra fila.';

create index task_assignments_org_user_idx on public.task_assignments (organization_id, user_id);
create index task_assignments_org_task_idx on public.task_assignments (organization_id, task_id);
create index task_assignments_assigned_by_idx on public.task_assignments (assigned_by);

alter table public.task_assignments enable row level security;

-- La tarea debe ser visible para quien consulta (la subconsulta pasa por la RLS de tasks).
create policy task_assignments_select on public.task_assignments
  for select to authenticated
  using (
    private.is_org_member(organization_id)
    and exists (select 1 from public.tasks t
                where t.organization_id = task_assignments.organization_id and t.id = task_assignments.task_id)
  );
create policy task_assignments_insert on public.task_assignments
  for insert to authenticated
  with check (
    private.is_org_member(organization_id)
    and assigned_by = (select auth.uid())
    and exists (select 1 from public.tasks t
                where t.organization_id = task_assignments.organization_id and t.id = task_assignments.task_id)
  );
create policy task_assignments_delete on public.task_assignments
  for delete to authenticated
  using (
    private.is_org_member(organization_id)
    and exists (select 1 from public.tasks t
                where t.organization_id = task_assignments.organization_id and t.id = task_assignments.task_id)
  );

grant select, delete on public.task_assignments to authenticated;
grant insert (organization_id, task_id, user_id) on public.task_assignments to authenticated;
grant select, insert, delete on public.task_assignments to service_role;

-- ── Vista para las listas de tareas ─────────────────────────────────────────
-- security_invoker: aplica la RLS de tasks, task_assignments, contacts y leads de quien consulta.
-- Oculta las tareas de un contacto o una oportunidad en la papelera (vuelven al restaurarlos).
create view public.task_list with (security_invoker = true) as
select
  t.id, t.organization_id, t.title, t.description, t.due_at, t.status, t.priority,
  t.completed_at, t.completed_by, t.contact_id, t.lead_id, t.created_by, t.created_at, t.updated_at,
  coalesce(t.contact_id, l.contact_id) as related_contact_id,
  coalesce(c.display_name, lc.display_name) as contact_name,
  l.title as lead_title,
  l.status as lead_status,
  array(
    select a.user_id from public.task_assignments a
    where a.organization_id = t.organization_id and a.task_id = t.id
    order by a.created_at, a.user_id
  ) as assignee_ids
from public.tasks t
left join public.contacts c on c.organization_id = t.organization_id and c.id = t.contact_id
left join public.leads l on l.organization_id = t.organization_id and l.id = t.lead_id
left join public.contacts lc on lc.organization_id = l.organization_id and lc.id = l.contact_id
where (t.contact_id is null or c.deleted_at is null)
  and (t.lead_id is null or l.deleted_at is null);

comment on view public.task_list is 'Tareas con su contacto, oportunidad y responsables. security_invoker: misma RLS que tasks.';

revoke all on public.task_list from anon, authenticated;
grant select on public.task_list to authenticated, service_role;

-- Para "Mis tareas" (assignee_ids @> {uid}) y "Seguimientos pendientes" (vencidas).
create index tasks_org_pending_due_idx on public.tasks (organization_id, due_at) where status = 'pending';

-- ── RPC: crear y editar una tarea con sus responsables, todo o nada ─────────
-- security INVOKER: corren con los permisos de quien llama, así que aplican las mismas políticas RLS, los
-- privilegios por columna y las FK compuestas que un insert/update directo. Solo agrupan las escrituras en
-- tasks y task_assignments en una transacción (CLAUDE.md: operaciones atómicas de varias tablas por RPC).
create function public.create_task(
  p_organization_id uuid,
  p_title text,
  p_description text default null,
  p_due_at timestamptz default null,
  p_priority text default 'normal',
  p_contact_id uuid default null,
  p_lead_id uuid default null,
  p_assignee_ids uuid[] default '{}'
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.tasks (organization_id, title, description, due_at, priority, contact_id, lead_id)
  values (p_organization_id, p_title, nullif(trim(p_description), ''), p_due_at, coalesce(p_priority, 'normal'),
          p_contact_id, p_lead_id)
  returning id into v_id;

  insert into public.task_assignments (organization_id, task_id, user_id)
  select distinct p_organization_id, v_id, u.user_id
  from unnest(coalesce(p_assignee_ids, '{}')) as u(user_id);

  return v_id;
end;
$$;

create function public.update_task(
  p_task_id uuid,
  p_title text,
  p_description text,
  p_due_at timestamptz,
  p_priority text,
  p_assignee_ids uuid[]
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org uuid;
begin
  update public.tasks
  set title = p_title,
      description = nullif(trim(p_description), ''),
      due_at = p_due_at,
      priority = coalesce(p_priority, 'normal')
  where id = p_task_id
  returning organization_id into v_org;

  -- La RLS filtró la fila (otro negocio, algo en la papelera) o ya no existe: mismo mensaje en todos los casos.
  if v_org is null then
    raise exception 'Esta tarea ya no está disponible.';
  end if;

  delete from public.task_assignments
  where task_id = p_task_id and not (user_id = any (coalesce(p_assignee_ids, '{}')));

  insert into public.task_assignments (organization_id, task_id, user_id)
  select distinct v_org, p_task_id, u.user_id
  from unnest(coalesce(p_assignee_ids, '{}')) as u(user_id)
  on conflict (task_id, user_id) do nothing;
end;
$$;

revoke all on function public.create_task(uuid, text, text, timestamptz, text, uuid, uuid, uuid[]) from public, anon;
revoke all on function public.update_task(uuid, text, text, timestamptz, text, uuid[]) from public, anon;
grant execute on function public.create_task(uuid, text, text, timestamptz, text, uuid, uuid, uuid[]) to authenticated, service_role;
grant execute on function public.update_task(uuid, text, text, timestamptz, text, uuid[]) to authenticated, service_role;
