-- Contactos y su historial (notas y actividades). Sesión 4.
-- docs/DATABASE.md §3.7 y §3.11; docs/SECURITY.md §3, §4 y §6.
--
-- `activities` se adelanta de la sesión 6 porque la ficha del contacto lleva notas e historial
-- (prompt de la sesión 4). Por ahora solo cuelga de contactos; la sesión 5 agrega `lead_id` y
-- reemplaza el check `activities_target_check` por `contact_id is not null or lead_id is not null`.

-- ── contacts ────────────────────────────────────────────────────────────────
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  first_name text not null check (char_length(trim(first_name)) between 1 and 100 and char_length(first_name) <= 100),
  last_name text check (char_length(last_name) <= 100),
  display_name text generated always as (trim(first_name || ' ' || coalesce(last_name, ''))) stored,
  email text check (char_length(email) <= 254 and email ~ '^\s*[^@\s]+@[^@\s]+\.[^@\s]+\s*$'),
  email_normalized text generated always as (lower(trim(email))) stored,
  phone text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  company_name text check (char_length(company_name) <= 150),
  job_title text check (char_length(job_title) <= 100),
  source text check (source in ('referral', 'website', 'social_media', 'walk_in', 'phone', 'whatsapp', 'event', 'other')),
  notes text check (char_length(notes) <= 5000),
  owner_id uuid,
  -- Texto de búsqueda: nombre, correo, teléfono y empresa, en minúsculas y sin acentos. La interfaz
  -- normaliza el término igual (src/features/contacts/search.ts). Sin pg_trgm: ver DATABASE.md §3.7.
  search_text text generated always as (
    translate(
      lower(first_name || ' ' || coalesce(last_name, '') || ' ' || coalesce(email, '') || ' '
            || coalesce(phone, '') || ' ' || coalesce(company_name, '')),
      'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
      'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc')
  ) stored,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null,
  unique (organization_id, id),
  -- El responsable debe ser miembro de la MISMA organización; si sale, el contacto queda sin responsable.
  constraint contacts_owner_fk foreign key (organization_id, owner_id)
    references public.organization_members (organization_id, user_id) on delete set null (owner_id)
);

comment on table public.contacts is 'Borrado lógico (deleted_at). Solo Owner y Admin borran, ven la papelera y restauran.';
comment on column public.contacts.phone is 'E.164, p. ej. +525512345678. La interfaz normaliza con libphonenumber-js.';

-- Duplicados: mismo correo (minúsculas) o mismo teléfono (E.164) en la misma organización, entre los no borrados.
create unique index contacts_org_email_unique on public.contacts (organization_id, email_normalized)
  where deleted_at is null and email_normalized is not null;
create unique index contacts_org_phone_unique on public.contacts (organization_id, phone)
  where deleted_at is null and phone is not null;
create index contacts_org_created_idx on public.contacts (organization_id, created_at desc) where deleted_at is null;
create index contacts_org_display_name_idx on public.contacts (organization_id, display_name) where deleted_at is null;
create index contacts_org_deleted_idx on public.contacts (organization_id, deleted_at desc) where deleted_at is not null;
create index contacts_org_owner_idx on public.contacts (organization_id, owner_id);
create index contacts_created_by_idx on public.contacts (created_by);
create index contacts_deleted_by_idx on public.contacts (deleted_by);

alter table public.contacts enable row level security;

-- deleted_at lo decide la base (ahora), y deleted_by es quien borró. Al restaurar se limpian los dos.
create function private.set_deleted_by()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    new.deleted_at := now();
    new.deleted_by := (select auth.uid());
  elsif new.deleted_at is null then
    new.deleted_by := null;
  else
    -- Ya estaba borrado: no se cambia la fecha ni el autor del borrado.
    new.deleted_at := old.deleted_at;
    new.deleted_by := old.deleted_by;
  end if;
  return new;
end;
$$;

revoke all on function private.set_deleted_by() from public, anon, authenticated;

create trigger set_updated_at before update on public.contacts
  for each row execute function private.set_updated_at();
create trigger prevent_immutable_changes before update on public.contacts
  for each row execute function private.prevent_immutable_changes('id', 'organization_id', 'created_by', 'created_at');
create trigger set_deleted_by before update of deleted_at on public.contacts
  for each row execute function private.set_deleted_by();

-- Políticas (SECURITY.md §4 "contacts").
create policy contacts_select on public.contacts
  for select to authenticated
  using (
    (deleted_at is null and private.is_org_member(organization_id))
    or private.has_org_role(organization_id, array['owner', 'admin'])
  );
create policy contacts_insert on public.contacts
  for insert to authenticated
  with check (
    private.is_org_member(organization_id)
    and created_by = (select auth.uid())
    and deleted_at is null
  );
-- Todos los miembros editan los contactos activos, pero no pueden borrarlos ni restaurarlos (la fila nueva
-- también debe quedar activa). Owner y Admin, además, borran (deleted_at = now()) y restauran (deleted_at = null).
-- Una sola política: dos permisivas para la misma acción las evalúa Postgres en cada fila (advisor 0006).
create policy contacts_update on public.contacts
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

grant select on public.contacts to authenticated;
grant insert (organization_id, first_name, last_name, email, phone, company_name, job_title, source, notes, owner_id)
  on public.contacts to authenticated;
grant update (first_name, last_name, email, phone, company_name, job_title, source, notes, owner_id, deleted_at)
  on public.contacts to authenticated;
grant select, insert, update, delete on public.contacts to service_role;

-- ── activities (notas e historial) ──────────────────────────────────────────
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  contact_id uuid,
  type text not null check (type in ('note', 'call', 'email', 'meeting', 'whatsapp', 'visit', 'stage_change')),
  body text check (char_length(body) <= 5000),
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}' check (jsonb_typeof(metadata) = 'object'),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint activities_contact_fk foreign key (organization_id, contact_id)
    references public.contacts (organization_id, id) on delete cascade,
  -- Sesión 5: pasa a `contact_id is not null or lead_id is not null`.
  constraint activities_target_check check (contact_id is not null),
  -- Una nota siempre tiene texto; una llamada o visita puede registrarse sin él.
  constraint activities_note_body_check check (type <> 'note' or char_length(trim(body)) >= 1)
);

comment on column public.activities.type is 'whatsapp = registro manual, sin integración. stage_change solo lo crea un trigger (sesión 5).';

create index activities_org_contact_occurred_idx on public.activities (organization_id, contact_id, occurred_at desc);
create index activities_created_by_idx on public.activities (created_by);

alter table public.activities enable row level security;

create trigger set_updated_at before update on public.activities
  for each row execute function private.set_updated_at();
create trigger prevent_immutable_changes before update on public.activities
  for each row execute function private.prevent_immutable_changes('id', 'organization_id', 'contact_id', 'created_by', 'created_at');

-- El contacto debe ser visible para quien consulta: la subconsulta pasa por la RLS de contacts, así que un
-- member no ve ni agrega notas de un contacto en la papelera; Owner y Admin sí las ven.
create policy activities_select on public.activities
  for select to authenticated
  using (
    private.is_org_member(organization_id)
    and exists (select 1 from public.contacts c
                where c.organization_id = activities.organization_id and c.id = activities.contact_id)
  );
create policy activities_insert on public.activities
  for insert to authenticated
  with check (
    private.is_org_member(organization_id)
    and created_by = (select auth.uid())
    and type <> 'stage_change'
    and exists (select 1 from public.contacts c
                where c.organization_id = activities.organization_id and c.id = activities.contact_id
                  and c.deleted_at is null)
  );
-- Solo el autor edita (decisión del usuario, 2026-11-17).
create policy activities_update on public.activities
  for update to authenticated
  using (private.is_org_member(organization_id) and created_by = (select auth.uid()) and type <> 'stage_change')
  with check (private.is_org_member(organization_id) and created_by = (select auth.uid()) and type <> 'stage_change');
-- Borran el autor, Owner o Admin.
create policy activities_delete on public.activities
  for delete to authenticated
  using (
    private.is_org_member(organization_id)
    and type <> 'stage_change'
    and (created_by = (select auth.uid()) or private.has_org_role(organization_id, array['owner', 'admin']))
  );

grant select, delete on public.activities to authenticated;
grant insert (organization_id, contact_id, type, body, occurred_at) on public.activities to authenticated;
grant update (type, body, occurred_at) on public.activities to authenticated;
grant select, insert, update, delete on public.activities to service_role;

-- ── Bitácora: borrado lógico y restauración ─────────────────────────────────
-- Igual que en 20261117170600, más: un UPDATE que cambia deleted_at se registra como soft_delete o restore.
create or replace function private.audit_row_change()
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
    elsif v_changes ? 'deleted_at' then
      v_action := case when v_new ->> 'deleted_at' is null then 'restore' else 'soft_delete' end;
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

-- notes no se copia (tamaño y privacidad); las columnas generadas solo repiten datos.
create trigger audit_row_change after insert or update or delete on public.contacts
  for each row execute function private.audit_row_change('notes', 'display_name', 'email_normalized', 'search_text');

create trigger record_usage_event after insert on public.contacts
  for each row execute function private.record_usage_event('contact.created');

-- ── Límite de contactos del plan ────────────────────────────────────────────
-- Igual que en 20261117180000, más contactos: se valida al crear y al restaurar (deleted_at → null).
-- Primero verifica que quien escribe sea miembro de ESA organización y, si no, responde lo mismo que la RLS
-- (42501): el trigger BEFORE corre antes que el WITH CHECK y no debe revelar el plan de otra organización.
create or replace function private.enforce_plan_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_count integer;
begin
  if tg_op = 'UPDATE' then
    -- Solo interesa restaurar un contacto (o, en la sesión 5, una oportunidad).
    if not (old.deleted_at is not null and new.deleted_at is null) then
      return new;
    end if;
  end if;

  if (select auth.uid()) is not null and (
       (tg_table_name = 'pipelines' and not private.has_org_role(new.organization_id, array['owner', 'admin']))
       or (tg_table_name = 'contacts' and not private.is_org_member(new.organization_id))
     ) then
    raise exception 'new row violates row-level security policy for table "%"', tg_table_name
      using errcode = '42501';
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
  end if;
  return new;
end;
$$;

create trigger enforce_plan_limits before insert or update of deleted_at on public.contacts
  for each row execute function private.enforce_plan_limits();
