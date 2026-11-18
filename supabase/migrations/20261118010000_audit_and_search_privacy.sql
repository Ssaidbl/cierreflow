-- Sesión 9: privacidad en la bitácora y en las búsquedas (decisiones del usuario sobre S9-3 y S9-4).
-- docs/SECURITY.md §3, §4 y §8; docs/DATABASE.md §3.16 y §4.2.
--
--   1. S9-3: en las tablas con datos personales, audit_logs guarda solo QUÉ campos cambiaron (cada uno con el
--      valor `true`), quién (actor_id, actor_label) y cuándo (created_at); nunca el valor anterior ni el nuevo.
--      Se limpian los registros que ya existían.
--   2. S9-4: búsquedas por RPC (POST): el término, el correo y el teléfono viajan en el cuerpo de la petición,
--      no en la URL que guardan los logs del gateway de la API.

-- ── 1. Bitácora sin valores personales ──────────────────────────────────────
-- Tablas con datos personales:
--   - contacts y leads: todo (nombres, correo, teléfono, empresa, puesto, y textos libres como el servicio o el
--     motivo de pérdida, que suelen mencionar a la persona);
--   - organizations: todo (RFC, razón social, dirección, correo y teléfono; en una persona física son suyos);
--   - organization_invitations: el correo invitado (email, email_normalized). El rol y las fechas se conservan:
--     no son datos personales y la bitácora del equipo los necesita ("Invitó a … como Administrador").
-- Las demás tablas (organization_members: ids y rol; embudo; configuración; plan) no guardan datos personales
-- en `changes` y conservan sus valores. Quién es cada persona va en actor_label/subject_label (decisión de la
-- sesión 7: la bitácora del equipo se entiende aunque alguien ya haya salido); en contactos y oportunidades
-- subject_label es siempre null.
-- immutable: solo transforma su argumento. Sin EXECUTE para authenticated: solo la usan el trigger y la limpieza.
create function private.redact_audit_changes(p_table_name text, p_changes jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when p_table_name in ('contacts', 'leads', 'organizations') then
      coalesce((select jsonb_object_agg(k, true) from jsonb_object_keys(p_changes) as k), '{}'::jsonb)
    when p_table_name = 'organization_invitations' then
      coalesce((select jsonb_object_agg(k, case when k in ('email', 'email_normalized') then 'true'::jsonb else v end)
                from jsonb_each(p_changes) as e(k, v)), '{}'::jsonb)
    else p_changes
  end;
$$;

revoke all on function private.redact_audit_changes(text, jsonb) from public, anon, authenticated;

-- Igual que en 20261117230000, más la redacción de `changes` justo antes de guardar (la acción —p. ej.
-- soft_delete o restore— ya se decidió con los valores reales, que nunca salen de la función).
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

  v_changes := private.redact_audit_changes(tg_table_name, v_changes);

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

-- Limpieza de los registros que ya existían (misma función que el trigger).
update public.audit_logs
set changes = private.redact_audit_changes(table_name, changes)
where table_name in ('contacts', 'leads', 'organizations', 'organization_invitations')
  and changes is distinct from private.redact_audit_changes(table_name, changes);

-- ── 2. Búsquedas por RPC ────────────────────────────────────────────────────
-- security INVOKER: la RLS de contacts, leads y lead_list de quien llama decide qué se ve (un member no ve la
-- papelera; nadie ve otro negocio). La interfaz las llama con supabase.rpc (POST): los datos personales van en
-- el cuerpo; en la URL solo quedan filtros sin datos personales (estado, etapa, ids, orden, página).
-- El término se compara como texto literal (strpos), así que %, _ o * no son comodines. Se pasa a minúsculas y
-- sin acentos igual que search_text; la interfaz además deja un teléfono solo con sus dígitos.

create function public.search_contacts(p_organization_id uuid, p_search text default null)
returns setof public.contacts
language sql
stable
security invoker
set search_path = ''
as $$
  select c.*
  from public.contacts c
  where c.organization_id = p_organization_id
    and (nullif(trim(p_search), '') is null
         or strpos(c.search_text,
                   translate(lower(trim(p_search)),
                     'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
                     'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc')) > 0);
$$;

create function public.search_leads(p_organization_id uuid, p_search text default null)
returns setof public.lead_list
language sql
stable
security invoker
set search_path = ''
as $$
  select l.*
  from public.lead_list l
  where l.organization_id = p_organization_id
    and (nullif(trim(p_search), '') is null
         or strpos(l.search_text,
                   translate(lower(trim(p_search)),
                     'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
                     'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc')) > 0);
$$;

-- Contactos activos que parecen el mismo: mismo correo (minúsculas), mismo teléfono (E.164) o mismo nombre
-- (sin importar mayúsculas). Hasta 3 por razón; cada contacto aparece una vez, con la primera razón
-- (correo, teléfono, nombre). p_exclude_id: el contacto que se está editando.
create function public.find_contact_duplicates(
  p_organization_id uuid,
  p_email text default null,
  p_phone text default null,
  p_display_name text default null,
  p_exclude_id uuid default null
)
returns table (id uuid, display_name text, email text, phone text, reason text)
language sql
stable
security invoker
set search_path = ''
as $$
  with candidates as (
    (select c.id, c.display_name, c.email, c.phone, 'email'::text as reason, 1 as rank
     from public.contacts c
     where c.organization_id = p_organization_id and c.deleted_at is null
       and nullif(trim(p_email), '') is not null and c.email_normalized = lower(trim(p_email))
       and (p_exclude_id is null or c.id <> p_exclude_id)
     limit 3)
    union all
    (select c.id, c.display_name, c.email, c.phone, 'phone', 2
     from public.contacts c
     where c.organization_id = p_organization_id and c.deleted_at is null
       and nullif(trim(p_phone), '') is not null and c.phone = trim(p_phone)
       and (p_exclude_id is null or c.id <> p_exclude_id)
     limit 3)
    union all
    (select c.id, c.display_name, c.email, c.phone, 'name', 3
     from public.contacts c
     where c.organization_id = p_organization_id and c.deleted_at is null
       and nullif(trim(p_display_name), '') is not null and lower(c.display_name) = lower(trim(p_display_name))
       and (p_exclude_id is null or c.id <> p_exclude_id)
     limit 3)
  )
  select d.id, d.display_name, d.email, d.phone, d.reason
  from (select distinct on (x.id) x.* from candidates x order by x.id, x.rank) d
  order by d.rank, d.display_name, d.id;
$$;

revoke all on function public.search_contacts(uuid, text) from public, anon;
revoke all on function public.search_leads(uuid, text) from public, anon;
revoke all on function public.find_contact_duplicates(uuid, text, text, text, uuid) from public, anon;
grant execute on function public.search_contacts(uuid, text) to authenticated;
grant execute on function public.search_leads(uuid, text) to authenticated;
grant execute on function public.find_contact_duplicates(uuid, text, text, text, uuid) to authenticated;
