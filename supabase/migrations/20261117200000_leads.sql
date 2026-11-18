-- Oportunidades (leads), su historial y la regla de contactos con oportunidades activas. Sesión 5.
-- docs/DATABASE.md §3.10 y §3.11; docs/SECURITY.md §3, §4 y §6.
--
-- Cambios respecto al diseño de la sesión 0 (pedidos en el prompt de la sesión 5):
--   - `closed_at` (se guarda al pasar a won o lost y se limpia al reabrir) en lugar de `won_at` / `lost_at`;
--     `status` ('open' | 'won' | 'lost') copia el tipo de la etapa. Los dos los mantiene la base.
--   - `activities` recibe `lead_id` y la fecha real (`occurred_at`) no puede ser futura.

-- ── leads ───────────────────────────────────────────────────────────────────
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  contact_id uuid not null,
  pipeline_id uuid not null,
  stage_id uuid not null,
  -- "Servicio de interés" en la interfaz.
  title text not null check (char_length(trim(title)) between 1 and 150 and char_length(title) <= 150),
  -- Valor estimado en MXN, sin IVA (decisión del usuario, 2026-11-17).
  value numeric(14, 2) not null default 0 check (value >= 0),
  next_follow_up_at timestamptz,
  owner_id uuid,
  -- Tipo de la etapa actual. Lo pone el trigger prepare_lead_row; nadie lo escribe a mano.
  status text not null default 'open' check (status in ('open', 'won', 'lost')),
  stage_changed_at timestamptz not null default now(),
  closed_at timestamptz,
  lost_reason text check (char_length(lost_reason) <= 500),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null,
  unique (organization_id, id),
  -- Contacto, embudo y responsable de la MISMA organización; la etapa, del mismo embudo.
  constraint leads_contact_fk foreign key (organization_id, contact_id)
    references public.contacts (organization_id, id) on delete restrict,
  constraint leads_pipeline_fk foreign key (organization_id, pipeline_id)
    references public.pipelines (organization_id, id) on delete restrict,
  constraint leads_stage_fk foreign key (pipeline_id, stage_id)
    references public.pipeline_stages (pipeline_id, id) on delete restrict,
  constraint leads_owner_fk foreign key (organization_id, owner_id)
    references public.organization_members (organization_id, user_id) on delete set null (owner_id),
  -- Cerrada (won/lost) ⇔ tiene closed_at. Solo una perdida lleva motivo.
  constraint leads_closed_check check ((status = 'open') = (closed_at is null)),
  constraint leads_lost_reason_status_check check (status = 'lost' or lost_reason is null)
);

comment on table public.leads is 'Oportunidades. Borrado lógico (deleted_at): solo Owner y Admin borran, ven la papelera y restauran.';
comment on column public.leads.status is 'Tipo de la etapa actual (open/won/lost), mantenido por private.prepare_lead_row. Activa = open y no borrada.';
comment on column public.leads.closed_at is 'Fecha en que pasó a won o lost. Se limpia al reabrir.';

create index leads_org_stage_follow_up_idx on public.leads (organization_id, stage_id, next_follow_up_at)
  where deleted_at is null;
create index leads_org_follow_up_idx on public.leads (organization_id, next_follow_up_at)
  where deleted_at is null and status = 'open';
create index leads_org_won_closed_idx on public.leads (organization_id, closed_at)
  where deleted_at is null and status = 'won';
create index leads_org_contact_idx on public.leads (organization_id, contact_id);
create index leads_org_pipeline_idx on public.leads (organization_id, pipeline_id);
create index leads_pipeline_stage_idx on public.leads (pipeline_id, stage_id);
create index leads_org_owner_idx on public.leads (organization_id, owner_id);
create index leads_org_deleted_idx on public.leads (organization_id, deleted_at desc) where deleted_at is not null;
create index leads_created_by_idx on public.leads (created_by);
create index leads_deleted_by_idx on public.leads (deleted_by);

alter table public.leads enable row level security;

-- Etapa → status, closed_at y stage_changed_at; contacto activo para una oportunidad activa.
-- invoker: lee pipeline_stages y contacts con la RLS de quien escribe.
create function private.prepare_lead_row()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_type text;
begin
  if tg_op = 'INSERT' or new.stage_id is distinct from old.stage_id then
    select s.stage_type into v_type
    from public.pipeline_stages s
    where s.id = new.stage_id and s.pipeline_id = new.pipeline_id;
    -- Si la etapa no existe o no es visible, la FK o la RLS rechazan la fila.
    if v_type is not null then
      new.stage_changed_at := now();
      if v_type = 'open' then
        new.closed_at := null;
      elsif tg_op = 'INSERT' or old.status is distinct from v_type then
        new.closed_at := now();
      else
        new.closed_at := old.closed_at;
      end if;
      if v_type <> 'lost' then
        new.lost_reason := null;
      end if;
      new.status := v_type;
    end if;
  else
    -- Sin cambio de etapa, nada de esto cambia (ni con la llave secreta).
    new.status := old.status;
    new.closed_at := old.closed_at;
    new.stage_changed_at := old.stage_changed_at;
  end if;

  new.lost_reason := nullif(trim(new.lost_reason), '');

  -- Una oportunidad activa necesita un contacto activo. Solo se revisa cuando pasa a estar activa o cambia
  -- de contacto. Si quien escribe no es miembro, decide la RLS (sin mensajes que revelen nada).
  if private.is_org_member(new.organization_id)
     and new.status = 'open' and new.deleted_at is null
     and (tg_op = 'INSERT' or new.contact_id is distinct from old.contact_id
          or old.deleted_at is not null or old.status <> 'open') then
    -- FOR SHARE: si a la vez alguien manda el contacto a la papelera, una de las dos operaciones espera.
    perform 1 from public.contacts c
    where c.organization_id = new.organization_id and c.id = new.contact_id and c.deleted_at is null
    for share;
    if not found then
      raise exception 'El contacto elegido no existe o está en la papelera.';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.prepare_lead_row() from public, anon, authenticated;

create trigger prepare_lead_row before insert or update on public.leads
  for each row execute function private.prepare_lead_row();
create trigger set_updated_at before update on public.leads
  for each row execute function private.set_updated_at();
create trigger prevent_immutable_changes before update on public.leads
  for each row execute function private.prevent_immutable_changes('id', 'organization_id', 'pipeline_id', 'created_by', 'created_at');
create trigger set_deleted_by before update of deleted_at on public.leads
  for each row execute function private.set_deleted_by();

-- Políticas: igual que contacts (SECURITY.md §4 "contacts y leads").
create policy leads_select on public.leads
  for select to authenticated
  using (
    (deleted_at is null and private.is_org_member(organization_id))
    or private.has_org_role(organization_id, array['owner', 'admin'])
  );
create policy leads_insert on public.leads
  for insert to authenticated
  with check (
    private.is_org_member(organization_id)
    and created_by = (select auth.uid())
    and deleted_at is null
  );
create policy leads_update on public.leads
  for update to authenticated
  using (
    (deleted_at is null and private.is_org_member(organization_id))
    or private.has_org_role(organization_id, array['owner', 'admin'])
  )
  with check (
    (deleted_at is null and private.is_org_member(organization_id))
    or private.has_org_role(organization_id, array['owner', 'admin'])
  );
-- Sin política de DELETE: no hay borrado físico por la API.

grant select on public.leads to authenticated;
grant insert (organization_id, contact_id, pipeline_id, stage_id, title, value, next_follow_up_at, owner_id, lost_reason)
  on public.leads to authenticated;
grant update (contact_id, stage_id, title, value, next_follow_up_at, owner_id, lost_reason, deleted_at)
  on public.leads to authenticated;
grant select, insert, update, delete on public.leads to service_role;

-- ── Lista con búsqueda ──────────────────────────────────────────────────────
-- security_invoker: aplica la RLS de leads y contacts de quien consulta. Busca por servicio y contacto,
-- sin acentos ni mayúsculas (la interfaz normaliza el término igual que en contactos).
create view public.lead_list with (security_invoker = true) as
select
  l.id, l.organization_id, l.contact_id, l.pipeline_id, l.stage_id, l.title, l.value, l.next_follow_up_at,
  l.owner_id, l.status, l.stage_changed_at, l.closed_at, l.lost_reason, l.created_by, l.created_at,
  l.updated_at, l.deleted_at, l.deleted_by,
  c.display_name as contact_name,
  c.company_name as contact_company,
  translate(lower(l.title),
    'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
    'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc') || ' ' || coalesce(c.search_text, '') as search_text
from public.leads l
left join public.contacts c on c.organization_id = l.organization_id and c.id = l.contact_id;

comment on view public.lead_list is 'Oportunidades con el nombre del contacto y texto de búsqueda. security_invoker: misma RLS que leads.';

revoke all on public.lead_list from anon, authenticated;
grant select on public.lead_list to authenticated, service_role;

-- ── activities: lead_id y fecha real ────────────────────────────────────────
alter table public.activities add column lead_id uuid;
alter table public.activities
  add constraint activities_lead_fk foreign key (organization_id, lead_id)
    references public.leads (organization_id, id) on delete cascade;
-- Una actividad es de un contacto o de una oportunidad (no de ambos, para que su visibilidad sea clara).
alter table public.activities drop constraint activities_target_check;
alter table public.activities add constraint activities_target_check check (num_nonnulls(contact_id, lead_id) = 1);
alter table public.activities add constraint activities_occurred_at_check check (occurred_at >= '2000-01-01');

create index activities_org_lead_occurred_idx on public.activities (organization_id, lead_id, occurred_at desc);

comment on column public.activities.occurred_at is 'Fecha real de la actividad (p. ej. una llamada de ayer). No puede ser futura.';

drop trigger prevent_immutable_changes on public.activities;
create trigger prevent_immutable_changes before update on public.activities
  for each row execute function private.prevent_immutable_changes('id', 'organization_id', 'contact_id', 'lead_id', 'created_by', 'created_at');

-- Fecha real sin futuro. Tolerancia de 5 minutos por relojes desfasados; la interfaz valida contra "ahora".
-- Un trigger y no un CHECK: now() cambia con el tiempo y un CHECK debe dar siempre lo mismo.
create function private.check_activity_occurred_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.occurred_at > now() + interval '5 minutes' then
    raise exception 'La fecha de la actividad no puede estar en el futuro.';
  end if;
  return new;
end;
$$;

revoke all on function private.check_activity_occurred_at() from public, anon, authenticated;

create trigger check_activity_occurred_at before insert or update of occurred_at on public.activities
  for each row execute function private.check_activity_occurred_at();

-- Políticas: el contacto o la oportunidad deben ser visibles para quien consulta (las subconsultas pasan por
-- su RLS): un member no ve ni agrega historial de algo en la papelera; Owner y Admin sí lo ven.
drop policy activities_select on public.activities;
drop policy activities_insert on public.activities;
create policy activities_select on public.activities
  for select to authenticated
  using (
    private.is_org_member(organization_id)
    and (contact_id is null or exists (
      select 1 from public.contacts c
      where c.organization_id = activities.organization_id and c.id = activities.contact_id))
    and (lead_id is null or exists (
      select 1 from public.leads l
      where l.organization_id = activities.organization_id and l.id = activities.lead_id))
  );
create policy activities_insert on public.activities
  for insert to authenticated
  with check (
    private.is_org_member(organization_id)
    and created_by = (select auth.uid())
    and type <> 'stage_change'
    and (contact_id is null or exists (
      select 1 from public.contacts c
      where c.organization_id = activities.organization_id and c.id = activities.contact_id
        and c.deleted_at is null))
    and (lead_id is null or exists (
      select 1 from public.leads l
      where l.organization_id = activities.organization_id and l.id = activities.lead_id
        and l.deleted_at is null))
  );

grant insert (lead_id) on public.activities to authenticated;

-- ── Historial automático del cambio de etapa ────────────────────────────────
-- security definer: nadie puede insertar actividades stage_change (política activities_insert), así el
-- historial no se falsifica. Corre AFTER UPDATE, cuando la RLS ya aceptó el cambio; no devuelve datos.
create function private.log_stage_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from public.pipeline_stages;
  v_to public.pipeline_stages;
begin
  select * into v_from from public.pipeline_stages where id = old.stage_id;
  select * into v_to from public.pipeline_stages where id = new.stage_id;
  insert into public.activities (organization_id, lead_id, type, body, occurred_at, metadata, created_by)
  values (
    new.organization_id,
    new.id,
    'stage_change',
    case when new.status = 'lost' then new.lost_reason end,
    now(),
    jsonb_build_object(
      'from_stage_id', old.stage_id, 'from_stage_name', v_from.name, 'from_stage_type', v_from.stage_type,
      'to_stage_id', new.stage_id, 'to_stage_name', v_to.name, 'to_stage_type', v_to.stage_type),
    (select auth.uid())
  );
  return null;
end;
$$;

revoke all on function private.log_stage_change() from public, anon, authenticated;

create trigger log_stage_change after update of stage_id on public.leads
  for each row when (old.stage_id is distinct from new.stage_id)
  execute function private.log_stage_change();

-- ── Bitácora y uso ──────────────────────────────────────────────────────────
create trigger audit_row_change after insert or update or delete on public.leads
  for each row execute function private.audit_row_change();
create trigger record_usage_event after insert on public.leads
  for each row execute function private.record_usage_event('lead.created');
create trigger record_lead_won_on_insert after insert on public.leads
  for each row when (new.status = 'won')
  execute function private.record_usage_event('lead.won');
create trigger record_lead_won after update of stage_id on public.leads
  for each row when (new.status = 'won' and old.status is distinct from 'won')
  execute function private.record_usage_event('lead.won');

-- ── Contacto con oportunidades activas ──────────────────────────────────────
-- invoker. Owner y Admin ven todas las oportunidades de su negocio, así que el conteo es completo. A quien no
-- es Owner/Admin lo rechaza la RLS por su rol (sin revelar nada de las oportunidades).
create function private.prevent_contact_delete_with_active_leads()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  if (select auth.uid()) is not null
     and not private.has_org_role(new.organization_id, array['owner', 'admin']) then
    return new;
  end if;
  select count(*) into v_count
  from public.leads l
  where l.organization_id = new.organization_id and l.contact_id = new.id
    and l.status = 'open' and l.deleted_at is null;
  if v_count = 1 then
    raise exception 'Este contacto tiene 1 oportunidad abierta. Ciérrala (como ganada o perdida) o elimínala antes de eliminar el contacto.';
  elsif v_count > 1 then
    raise exception 'Este contacto tiene % oportunidades abiertas. Ciérralas (como ganadas o perdidas) o elimínalas antes de eliminar el contacto.', v_count;
  end if;
  return new;
end;
$$;

revoke all on function private.prevent_contact_delete_with_active_leads() from public, anon, authenticated;

create trigger prevent_contact_delete_with_active_leads before update of deleted_at on public.contacts
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.prevent_contact_delete_with_active_leads();

-- ── Límite de oportunidades activas del plan ────────────────────────────────
-- Igual que en 20261117190000, más leads: se valida cuando una oportunidad PASA a estar activa (crear en una
-- etapa abierta, restaurar o reabrir; decisión del usuario, 2026-11-17). Primero verifica que quien escribe
-- sea miembro de ESA organización y, si no, responde lo mismo que la RLS (42501), antes de leer nada.
create or replace function private.enforce_plan_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_count integer;
  v_stage_type text;
begin
  if tg_op = 'UPDATE' then
    if tg_table_name = 'contacts' then
      -- Solo interesa restaurar un contacto.
      if not (old.deleted_at is not null and new.deleted_at is null) then
        return new;
      end if;
    elsif tg_table_name = 'leads' then
      -- Si ya estaba activa, no cambia el conteo.
      if old.deleted_at is null and old.status = 'open' then
        return new;
      end if;
    end if;
  end if;

  if (select auth.uid()) is not null and (
       (tg_table_name = 'pipelines' and not private.has_org_role(new.organization_id, array['owner', 'admin']))
       or (tg_table_name in ('contacts', 'leads') and not private.is_org_member(new.organization_id))
     ) then
    raise exception 'new row violates row-level security policy for table "%"', tg_table_name
      using errcode = '42501';
  end if;

  if tg_table_name = 'leads' then
    -- Solo cuenta si queda activa (etapa abierta y no borrada).
    select s.stage_type into v_stage_type
    from public.pipeline_stages s
    where s.id = new.stage_id and s.pipeline_id = new.pipeline_id and s.organization_id = new.organization_id;
    if v_stage_type is distinct from 'open' or new.deleted_at is not null then
      return new;
    end if;
  end if;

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
  elsif tg_table_name = 'contacts' then
    select p.max_contacts into v_limit
    from public.organization_subscriptions s join public.plans p on p.id = s.plan_id
    where s.organization_id = new.organization_id;
    select count(*) into v_count from public.contacts
    where organization_id = new.organization_id and deleted_at is null;
    if v_limit is not null and v_count >= v_limit then
      raise exception 'Tu plan permite hasta % %.', v_limit, case when v_limit = 1 then 'contacto' else 'contactos' end;
    end if;
  elsif tg_table_name = 'leads' then
    select p.max_active_leads into v_limit
    from public.organization_subscriptions s join public.plans p on p.id = s.plan_id
    where s.organization_id = new.organization_id;
    select count(*) into v_count from public.leads
    where organization_id = new.organization_id and deleted_at is null and status = 'open';
    if v_limit is not null and v_count >= v_limit then
      raise exception 'Tu plan permite hasta % %. Cierra (como ganada o perdida) o elimina alguna para agregar otra.',
        v_limit, case when v_limit = 1 then 'oportunidad activa' else 'oportunidades activas' end;
    end if;
  end if;
  return new;
end;
$$;

create trigger enforce_plan_limits before insert or update of deleted_at, stage_id on public.leads
  for each row execute function private.enforce_plan_limits();
