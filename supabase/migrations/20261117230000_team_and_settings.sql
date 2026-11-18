-- Sesión 7: equipo y configuración.
-- docs/DATABASE.md §3.4, §3.5, §3.9, §3.16 y §4; docs/SECURITY.md §3 y §4.
--
--   1. Bitácora con acciones explícitas del equipo (entrar, salir, ser quitado, invitar, cancelar, transferir)
--      y con nombres legibles guardados en el momento (actor_label, subject_label), para que siga
--      entendiéndose cuando alguien ya salió del negocio.
--   2. transfer_ownership ya no escribe la bitácora a mano: lo hace el trigger.
--   3. Límite de usuarios del plan en la base: también un INSERT directo en organization_invitations
--      cuenta miembros + invitaciones vigentes.
--   4. Editor del embudo: add_pipeline_stage y reorder_pipeline_stages (invoker); una etapa con
--      oportunidades no se borra (mensaje claro).

-- ── 1. audit_logs: acciones nuevas y nombres legibles ───────────────────────
alter table public.audit_logs drop constraint audit_logs_action_check;
alter table public.audit_logs add constraint audit_logs_action_check check (action in (
  'insert', 'update', 'delete', 'soft_delete', 'restore',
  'role_change', 'ownership_transfer',
  'member_join', 'member_leave', 'member_remove',
  'invitation_create', 'invitation_revoke', 'invitation_accept'));

alter table public.audit_logs
  add column actor_label text check (char_length(actor_label) <= 500),
  add column subject_label text check (char_length(subject_label) <= 500);

comment on column public.audit_logs.actor_label is
  'Nombre y correo de quien hizo el cambio, en ese momento. Solo para mostrar: la identidad es actor_id.';
comment on column public.audit_logs.subject_label is
  'De quién o de qué trata el registro, en ese momento (persona, correo invitado, etapa, negocio).';

-- "Nombre (correo)" de una cuenta, o solo el correo. El nombre lo escribe cada usuario, así que siempre
-- va acompañado del correo (que no puede editar) para que nadie se haga pasar por otro en la bitácora.
-- invoker: solo la llama audit_row_change (definer); authenticated no tiene EXECUTE.
create function private.profile_label(p_user_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case when nullif(trim(p.full_name), '') is null then p.email
              else trim(p.full_name) || ' (' || p.email || ')' end
  from public.profiles p
  where p.id = p_user_id;
$$;

revoke all on function private.profile_label(uuid) from public, anon, authenticated;

-- Igual que en 20261117190000, más: acciones explícitas del equipo y de las invitaciones, nombres legibles y
-- la transferencia de propiedad registrada una sola vez (en la fila del nuevo propietario).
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
  v_uid uuid := (select auth.uid());
  v_org uuid;
  v_action text := lower(tg_op);
  v_changes jsonb := '{}'::jsonb;
  v_subject text;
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

  if tg_op = 'UPDATE' and v_changes = '{}'::jsonb then
    return null;
  end if;

  if tg_table_name = 'organization_members' then
    if tg_op = 'INSERT' then
      v_action := 'member_join';
    elsif tg_op = 'DELETE' then
      v_action := case when v_uid is not null and v_uid = (v_old ->> 'user_id')::uuid
                       then 'member_leave' else 'member_remove' end;
    elsif v_changes ? 'role' then
      if v_new ->> 'role' = 'owner' then
        v_action := 'ownership_transfer';
      elsif v_old ->> 'role' = 'owner' then
        -- Solo hay un owner (restricción de exclusión): quien deja de serlo lo hace en la misma sentencia
        -- en que otro pasa a serlo, y esa fila ya registra la transferencia.
        return null;
      else
        v_action := 'role_change';
      end if;
    end if;
  elsif tg_table_name = 'organization_invitations' then
    if tg_op = 'INSERT' then
      v_action := 'invitation_create';
    elsif tg_op = 'UPDATE' and v_changes ? 'accepted_at' then
      v_action := 'invitation_accept';
    elsif tg_op = 'UPDATE' and v_changes ? 'revoked_at' then
      v_action := 'invitation_revoke';
    end if;
  elsif tg_op = 'UPDATE' and v_changes ? 'deleted_at' then
    v_action := case when v_new ->> 'deleted_at' is null then 'restore' else 'soft_delete' end;
  end if;

  v_subject := case tg_table_name
    when 'organization_members' then private.profile_label((v_row ->> 'user_id')::uuid)
    when 'organization_invitations' then v_row ->> 'email_normalized'
    when 'organizations' then v_row ->> 'name'
    when 'pipelines' then v_row ->> 'name'
    when 'pipeline_stages' then v_row ->> 'name'
    else null
  end;

  insert into public.audit_logs (organization_id, actor_id, actor_label, action, table_name, record_id,
                                 subject_label, changes)
  values (
    v_org,
    v_uid,
    private.profile_label(v_uid),
    v_action,
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'user_id', v_row ->> 'organization_id'),
    left(v_subject, 500),
    v_changes
  );
  return null;
end;
$$;

-- ── 2. transfer_ownership: la bitácora la escribe el trigger ────────────────
-- Igual que en 20261117170700, sin el INSERT manual en audit_logs (quedaba duplicado con los dos
-- role_change del trigger).
create or replace function public.transfer_ownership(p_organization_id uuid, p_new_owner_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id and user_id = v_uid and role = 'owner'
  ) then
    raise exception 'Solo el propietario puede transferir la propiedad.' using errcode = '42501';
  end if;
  if p_new_owner_id = v_uid then
    raise exception 'Ya eres el propietario.';
  end if;
  if not exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id and user_id = p_new_owner_id
  ) then
    raise exception 'Esa persona no es miembro del negocio.';
  end if;

  update public.organization_members
  set role = case when user_id = p_new_owner_id then 'owner' else 'admin' end
  where organization_id = p_organization_id and user_id in (v_uid, p_new_owner_id);
end;
$$;

-- ── 3. Límite de usuarios: miembros + invitaciones vigentes, en la base ─────
-- Igual que en 20261117200000, más la rama de organization_invitations. Miembros e invitaciones comparten
-- el bloqueo por negocio, así que aceptar e invitar al mismo tiempo no rebasan el límite.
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
  v_lock_scope text := tg_table_name;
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

  -- Antes de leer el plan: quien inserta debe tener permiso en ESA organización; si no, la misma
  -- respuesta que la RLS (docs/SECURITY.md §7, oráculo por triggers BEFORE).
  if (select auth.uid()) is not null and (
       (tg_table_name in ('pipelines', 'organization_invitations')
        and not private.has_org_role(new.organization_id, array['owner', 'admin']))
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
  elsif tg_table_name = 'organization_invitations' then
    -- Solo ocupa un lugar una invitación vigente (sin aceptar, sin cancelar y sin vencer).
    if new.accepted_at is not null or new.revoked_at is not null or new.expires_at <= now() then
      return new;
    end if;
  end if;

  if tg_table_name in ('organization_members', 'organization_invitations') then
    v_lock_scope := 'members';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cierreflow.plan_limit.' || v_lock_scope || '.' || new.organization_id, 0));

  if tg_table_name = 'organization_members' then
    select p.max_members into v_limit
    from public.organization_subscriptions s join public.plans p on p.id = s.plan_id
    where s.organization_id = new.organization_id;
    select count(*) into v_count from public.organization_members where organization_id = new.organization_id;
    if v_limit is not null and v_count >= v_limit then
      raise exception 'Tu plan permite hasta % miembros.', v_limit;
    end if;
  elsif tg_table_name = 'organization_invitations' then
    select p.max_members into v_limit
    from public.organization_subscriptions s join public.plans p on p.id = s.plan_id
    where s.organization_id = new.organization_id;
    select (select count(*) from public.organization_members where organization_id = new.organization_id)
         + (select count(*) from public.organization_invitations
            where organization_id = new.organization_id and accepted_at is null and revoked_at is null
              and expires_at > now())
      into v_count;
    if v_limit is not null and v_count >= v_limit then
      raise exception 'Tu plan permite hasta % miembros, contando las invitaciones pendientes.', v_limit;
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

create trigger enforce_plan_limits before insert on public.organization_invitations
  for each row execute function private.enforce_plan_limits();

-- ── 4. Editor del embudo ────────────────────────────────────────────────────

-- Una etapa con oportunidades (también las de la papelera) no se borra: mensaje claro en vez del 23503
-- de la FK `restrict`. invoker: solo Owner/Admin pasan la RLS de DELETE en pipeline_stages (a nadie más le
-- llega este trigger) y ellos ven todas las oportunidades, incluidas las borradas.
-- Se llama "restrict_…" para ejecutarse DESPUÉS de protect_pipeline_integrity (orden alfabético): Ganado y
-- Perdido responden primero que no se pueden borrar.
create function private.restrict_stage_delete_with_leads()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_total integer;
  v_trashed integer;
  v_message text;
begin
  -- Borrado en cascada del negocio o del embudo: no aplica.
  if not exists (select 1 from public.pipelines where id = old.pipeline_id) then
    return old;
  end if;

  select count(*), count(*) filter (where deleted_at is not null)
    into v_total, v_trashed
  from public.leads where pipeline_id = old.pipeline_id and stage_id = old.id;
  if v_total = 0 then
    return old;
  end if;

  v_message := format('Esta etapa tiene %s %s', v_total,
                      case when v_total = 1 then 'oportunidad' else 'oportunidades' end);
  if v_trashed > 0 then
    v_message := v_message || format(' (%s en la papelera)', v_trashed);
  end if;
  v_message := v_message || case when v_total = 1
                                 then '. Muévela a otra etapa antes de eliminarla.'
                                 else '. Muévelas a otra etapa antes de eliminarla.' end;
  if v_trashed > 0 then
    v_message := v_message || ' Las que están en la papelera, restáuralas primero.';
  end if;
  raise exception '%', v_message;
end;
$$;

revoke all on function private.restrict_stage_delete_with_leads() from public, anon, authenticated;

create trigger restrict_stage_delete_with_leads before delete on public.pipeline_stages
  for each row execute function private.restrict_stage_delete_with_leads();

-- add_pipeline_stage: agrega una etapa abierta al final de las abiertas (antes de Ganado y Perdido) y
-- vuelve a numerar sin huecos. invoker: la RLS de pipeline_stages aplica normalmente.
create function public.add_pipeline_stage(p_pipeline_id uuid, p_name text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_name text := trim(p_name);
  v_org uuid;
  v_open integer;
  v_id uuid;
begin
  -- Solo Owner/Admin del negocio del embudo. Un embudo ajeno o inventado responde lo mismo (sin revelar si
  -- existe). Luego se bloquea el embudo: dos personas editando a la vez se forman en fila.
  select organization_id into v_org from public.pipelines where id = p_pipeline_id;
  if v_org is null or not private.has_org_role(v_org, array['owner', 'admin']) then
    raise exception 'No tienes permiso para editar este embudo.' using errcode = '42501';
  end if;
  perform 1 from public.pipelines where id = p_pipeline_id for update;
  if v_name is null or char_length(v_name) not between 1 and 60 then
    raise exception 'Escribe el nombre de la etapa (hasta 60 caracteres).' using errcode = '22023';
  end if;
  if exists (select 1 from public.pipeline_stages
             where pipeline_id = p_pipeline_id and lower(name) = lower(v_name)) then
    raise exception 'Ya hay una etapa con ese nombre.';
  end if;

  select count(*) into v_open from public.pipeline_stages where pipeline_id = p_pipeline_id and stage_type = 'open';

  -- Abiertas 0..n-1 en su orden actual, la nueva en n, Ganado n+1 y Perdido n+2. Solo se tocan las filas
  -- que cambian (la bitácora registra solo eso). La posición única se comprueba al final de la sentencia.
  update public.pipeline_stages s
  set position = t.new_position
  from (
    select id,
           case stage_type
             when 'open' then (row_number() over (partition by stage_type = 'open' order by position))::integer - 1
             when 'won' then v_open + 1
             else v_open + 2
           end as new_position
    from public.pipeline_stages
    where pipeline_id = p_pipeline_id
  ) t
  where s.id = t.id and s.position <> t.new_position;

  insert into public.pipeline_stages (organization_id, pipeline_id, name, stage_type, position)
  values (v_org, p_pipeline_id, v_name, 'open', v_open)
  returning id into v_id;
  return v_id;
end;
$$;

-- reorder_pipeline_stages: recibe TODAS las etapas abiertas del embudo en el orden deseado. Ganado y
-- Perdido siempre quedan al final. invoker.
create function public.reorder_pipeline_stages(p_pipeline_id uuid, p_stage_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_org uuid;
  v_open integer;
begin
  -- Solo Owner/Admin del negocio del embudo. Un embudo ajeno o inventado responde lo mismo (sin revelar si
  -- existe). Luego se bloquea el embudo: dos personas editando a la vez se forman en fila.
  select organization_id into v_org from public.pipelines where id = p_pipeline_id;
  if v_org is null or not private.has_org_role(v_org, array['owner', 'admin']) then
    raise exception 'No tienes permiso para editar este embudo.' using errcode = '42501';
  end if;
  perform 1 from public.pipelines where id = p_pipeline_id for update;

  select count(*) into v_open from public.pipeline_stages where pipeline_id = p_pipeline_id and stage_type = 'open';
  if p_stage_ids is null
     or cardinality(p_stage_ids) <> v_open
     or (select count(distinct x) from unnest(p_stage_ids) as x) <> v_open
     or exists (select 1 from unnest(p_stage_ids) as x
                where not exists (select 1 from public.pipeline_stages s
                                  where s.id = x and s.pipeline_id = p_pipeline_id and s.stage_type = 'open')) then
    raise exception 'La lista de etapas no coincide con el embudo. Recarga la página e inténtalo de nuevo.'
      using errcode = '22023';
  end if;

  update public.pipeline_stages s
  set position = t.new_position
  from (
    select x.id, (x.ord - 1)::integer as new_position
    from unnest(p_stage_ids) with ordinality as x(id, ord)
    union all
    select id, case stage_type when 'won' then v_open else v_open + 1 end
    from public.pipeline_stages
    where pipeline_id = p_pipeline_id and stage_type <> 'open'
  ) t
  where s.id = t.id and s.pipeline_id = p_pipeline_id and s.position <> t.new_position;
end;
$$;

revoke all on function public.add_pipeline_stage(uuid, text) from public, anon;
revoke all on function public.reorder_pipeline_stages(uuid, uuid[]) from public, anon;
grant execute on function public.add_pipeline_stage(uuid, text) to authenticated;
grant execute on function public.reorder_pipeline_stages(uuid, uuid[]) to authenticated;
