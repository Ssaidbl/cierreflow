-- Envíos repetidos sin duplicados (auditoría de cumplimiento, 2026-11-18; docs/DATABASE.md §5, SECURITY.md §4).
--
-- Cada formulario de creación genera un UUID una sola vez (`request_id`) y lo manda con la petición. Si la misma
-- petición llega dos veces (doble clic, Enter repetido, reintento después de un corte de red), no se crea un
-- segundo registro:
--   - create_organization y create_task devuelven el registro que esa misma persona ya creó con ese request_id;
--   - en contactos y oportunidades (insert directo), un índice único rechaza el segundo insert y la app busca el
--     registro por su request_id (src/lib/idempotency.ts).
-- El request_id es único por negocio (o por cuenta, en negocios): no revela nada de otros negocios. Nadie lo
-- puede cambiar después (sin privilegio de UPDATE) y no se guarda en la bitácora.
-- Las invitaciones ya no se duplican: organization_invitations_pending_email_key (una pendiente por correo).

alter table public.organizations add column request_id uuid;
alter table public.contacts add column request_id uuid;
alter table public.leads add column request_id uuid;
alter table public.tasks add column request_id uuid;

-- NULL no choca con NULL: los registros sin request_id (seed, versiones anteriores) no se afectan.
alter table public.organizations
  add constraint organizations_request_id_key unique (created_by, request_id);
alter table public.contacts
  add constraint contacts_request_id_key unique (organization_id, request_id);
alter table public.leads
  add constraint leads_request_id_key unique (organization_id, request_id);
alter table public.tasks
  add constraint tasks_request_id_key unique (organization_id, request_id);

-- Contactos y oportunidades se crean con insert directo (RLS); tareas con create_task (invoker), que inserta con
-- los privilegios de quien llama. Negocios: create_organization (definer).
grant insert (request_id) on public.contacts to authenticated;
grant insert (request_id) on public.leads to authenticated;
grant insert (request_id) on public.tasks to authenticated;

-- La bitácora no guarda el request_id (es un dato técnico, no un cambio del negocio).
drop trigger audit_row_change on public.organizations;
create trigger audit_row_change after insert or update or delete on public.organizations
  for each row execute function private.audit_row_change('request_id');
drop trigger audit_row_change on public.contacts;
create trigger audit_row_change after insert or update or delete on public.contacts
  for each row execute function private.audit_row_change('notes', 'display_name', 'email_normalized', 'search_text',
                                                         'request_id');
drop trigger audit_row_change on public.leads;
create trigger audit_row_change after insert or update or delete on public.leads
  for each row execute function private.audit_row_change('request_id');

-- ── create_organization ─────────────────────────────────────────────────────
-- Igual que en 20261117170700_rpc_functions.sql, más p_request_id. La búsqueda va DESPUÉS del bloqueo (dos
-- llamadas simultáneas se forman) y ANTES del máximo de 2 negocios (repetir el segundo devuelve el segundo, no
-- el error del límite).
drop function public.create_organization(text);

create function public.create_organization(p_name text, p_request_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := trim(p_name);
  v_org_id uuid;
  v_plan_id uuid;
  v_pipeline_id uuid;
begin
  if v_uid is null then
    raise exception 'Debes iniciar sesión.' using errcode = '42501';
  end if;
  if v_name is null or char_length(v_name) not between 2 and 120 then
    raise exception 'El nombre del negocio debe tener entre 2 y 120 caracteres.' using errcode = '22023';
  end if;

  -- Evita que dos llamadas simultáneas rebasen el límite o creen el mismo negocio dos veces.
  perform pg_advisory_xact_lock(hashtextextended('cierreflow.create_organization.' || v_uid, 0));

  if p_request_id is not null then
    select id into v_org_id from public.organizations
    where created_by = v_uid and request_id = p_request_id;
    if v_org_id is not null then
      return v_org_id;
    end if;
  end if;

  if (select count(*) from public.organization_members where user_id = v_uid and role = 'owner') >= 2 then
    raise exception 'Ya eres propietario de 2 negocios, el máximo permitido.';
  end if;

  select id into v_plan_id from public.plans where code = 'free' and is_active;
  if v_plan_id is null then
    raise exception 'No hay un plan disponible. Intenta más tarde.';
  end if;

  insert into public.organizations (name, created_by, request_id)
  values (v_name, v_uid, p_request_id)
  returning id into v_org_id;
  insert into public.organization_subscriptions (organization_id, plan_id, status) values (v_org_id, v_plan_id, 'active');
  insert into public.organization_members (organization_id, user_id, role) values (v_org_id, v_uid, 'owner');
  insert into public.organization_settings (organization_id) values (v_org_id);

  insert into public.pipelines (organization_id, name, is_default, position, created_by)
  values (v_org_id, 'Embudo de ventas', true, 0, v_uid)
  returning id into v_pipeline_id;

  insert into public.pipeline_stages (organization_id, pipeline_id, name, stage_type, position)
  values
    (v_org_id, v_pipeline_id, 'Nuevo', 'open', 0),
    (v_org_id, v_pipeline_id, 'Contactado', 'open', 1),
    (v_org_id, v_pipeline_id, 'Cotización enviada', 'open', 2),
    (v_org_id, v_pipeline_id, 'Negociación', 'open', 3),
    (v_org_id, v_pipeline_id, 'Ganado', 'won', 4),
    (v_org_id, v_pipeline_id, 'Perdido', 'lost', 5);

  return v_org_id;
end;
$$;

revoke all on function public.create_organization(text, uuid) from public, anon;
grant execute on function public.create_organization(text, uuid) to authenticated;

-- ── create_task ─────────────────────────────────────────────────────────────
-- Igual que en 20261117220000_task_links_and_assignments.sql (security invoker: RLS y privilegios de quien
-- llama), más p_request_id. Solo devuelve una tarea que la misma persona creó en ese negocio y que puede ver.
drop function public.create_task(uuid, text, text, timestamptz, text, uuid, uuid, uuid[]);

create function public.create_task(
  p_organization_id uuid,
  p_title text,
  p_description text default null,
  p_due_at timestamptz default null,
  p_priority text default 'normal',
  p_contact_id uuid default null,
  p_lead_id uuid default null,
  p_assignee_ids uuid[] default '{}',
  p_request_id uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_request_id is not null then
    select id into v_id from public.tasks
    where organization_id = p_organization_id and request_id = p_request_id
      and created_by = (select auth.uid());
    if v_id is not null then
      return v_id;
    end if;
  end if;

  begin
    insert into public.tasks (organization_id, title, description, due_at, priority, contact_id, lead_id, request_id)
    values (p_organization_id, p_title, nullif(trim(p_description), ''), p_due_at, coalesce(p_priority, 'normal'),
            p_contact_id, p_lead_id, p_request_id)
    returning id into v_id;
  exception when unique_violation then
    -- Dos llamadas simultáneas con el mismo request_id: la segunda espera a que la primera termine y choca
    -- con tasks_request_id_key. Si la tarea es de quien llama, se devuelve; si no, el error sigue.
    select id into v_id from public.tasks
    where organization_id = p_organization_id and request_id = p_request_id
      and created_by = (select auth.uid());
    if v_id is null then
      raise;
    end if;
    return v_id;
  end;

  insert into public.task_assignments (organization_id, task_id, user_id)
  select distinct p_organization_id, v_id, u.user_id
  from unnest(coalesce(p_assignee_ids, '{}')) as u(user_id);

  return v_id;
end;
$$;

revoke all on function public.create_task(uuid, text, text, timestamptz, text, uuid, uuid, uuid[], uuid)
  from public, anon;
grant execute on function public.create_task(uuid, text, text, timestamptz, text, uuid, uuid, uuid[], uuid)
  to authenticated, service_role;

comment on column public.organizations.request_id is
  'UUID del formulario que lo creó: repetir la petición devuelve este negocio (create_organization).';
comment on column public.contacts.request_id is
  'UUID del formulario que lo creó: un segundo insert con el mismo valor se rechaza (envíos repetidos).';
comment on column public.leads.request_id is
  'UUID del formulario que la creó: un segundo insert con el mismo valor se rechaza (envíos repetidos).';
comment on column public.tasks.request_id is
  'UUID del formulario que la creó: repetir la petición devuelve esta tarea (create_task).';
