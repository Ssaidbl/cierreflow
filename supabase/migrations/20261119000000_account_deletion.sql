-- Borrado completo de una cuenta: cuentas de prueba y solicitudes de cancelación (derechos ARCO), 2026-11-18.
--
-- Por qué: "Delete user" en el panel de Supabase hace `delete from auth.users`. Con una cuenta propietaria, la
-- cascada (auth.users → profiles → organization_members) borra su membresía de owner y el trigger
-- ensure_owner_remains lo rechaza ("El negocio debe tener un propietario…"): el panel solo muestra
-- "Database error deleting user". Ese trigger se queda como está: un negocio nunca debe quedar sin dueño, y un
-- clic en el panel no debe poder borrar negocios enteros.
--
-- Qué hace private.delete_account(correo, negocios_que_se_borran, motivo), en una sola transacción:
--   1. Borra los negocios donde la cuenta es la dueña (cada negocio tiene exactamente una), con todos sus datos
--      (FK `on delete cascade`). Antes compara cuántos son con el número que el operador vio en la vista previa.
--   2. Borra las invitaciones a su correo en los demás negocios (también las aceptadas: guardan el correo).
--   3. La quita de los negocios donde no es dueña. Esos negocios se quedan con todos sus datos: lo que ella creó
--      queda sin autor y sin responsable (FK `on delete set null`).
--   4. Quita sus datos personales de las bitácoras de esos negocios: su nombre y correo (actor_label,
--      subject_label) pasan a "Cuenta eliminada" y su id desaparece de record_id, changes y usage_events. Borra
--      las entradas que el propio borrado genera como efecto secundario (los `set null`, la invitación borrada):
--      en cada negocio solo queda "Quitó a Cuenta eliminada del equipo".
--   5. Borra su rastro en Auth (bitácora de Auth, flujos PKCE, refresh tokens) y la cuenta (auth.users; la
--      cascada borra el perfil, identidades y sesiones).
--   6. Registra la cancelación en public.account_deletions: fecha, motivo y cuántos negocios se borraron y de
--      cuántos salió. Sin correo, nombre ni id.
--
-- private.account_deletion_preview(correo) muestra lo mismo sin cambiar nada.
--
-- Las dos son security invoker y solo las ejecuta `postgres` (Editor de SQL del panel), igual que las purgas;
-- `private` no está expuesto en la API y anon/authenticated no tienen EXECUTE.

-- ── Registro de cancelaciones (sin datos personales) ────────────────────────
create table public.account_deletions (
  id bigint generated always as identity primary key,
  deleted_at timestamptz not null default now(),
  reason text not null check (reason in ('arco_request', 'test_account')),
  organizations_deleted integer not null check (organizations_deleted >= 0),
  memberships_removed integer not null check (memberships_removed >= 0)
);

comment on table public.account_deletions is
  'Una fila por cuenta borrada con private.delete_account(): fecha, motivo y conteos. Sin datos personales. '
  'Nadie la lee ni la escribe por la API.';

alter table public.account_deletions enable row level security;
revoke all on table public.account_deletions from public, anon, authenticated;

-- ── Vista previa ────────────────────────────────────────────────────────────
create or replace function private.account_deletion_preview(p_email text)
returns table (item text, name text, detail text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_uid uuid;
  v_name text;
  v_owned integer;
begin
  select u.id into v_uid from auth.users u where lower(u.email) = v_email;
  if v_uid is null then
    raise exception 'No hay ninguna cuenta con el correo %.', v_email using errcode = 'P0002';
  end if;
  select nullif(trim(p.full_name), '') into v_name from public.profiles p where p.id = v_uid;

  item := 'Cuenta que se borra';
  name := v_email;
  detail := case when v_name is null then 'Sin nombre.' else 'Nombre: ' || v_name || '.' end;
  return next;

  return query
  select 'Negocio que se borra con todos sus datos'::text, o.name,
    format('%s %s y %s en la papelera, %s %s, %s %s. Otras personas que pierden acceso: %s.',
      c.active, case when c.active = 1 then 'contacto activo' else 'contactos activos' end, c.trashed,
      l.n, case when l.n = 1 then 'oportunidad' else 'oportunidades' end,
      t.n, case when t.n = 1 then 'tarea' else 'tareas' end,
      (select count(*) from public.organization_members x where x.organization_id = o.id and x.user_id <> v_uid))
  from public.organization_members m
  join public.organizations o on o.id = m.organization_id
  cross join lateral (select count(*) filter (where k.deleted_at is null) as active,
                             count(*) filter (where k.deleted_at is not null) as trashed
                      from public.contacts k where k.organization_id = o.id) c
  cross join lateral (select count(*) as n from public.leads k where k.organization_id = o.id) l
  cross join lateral (select count(*) as n from public.tasks k where k.organization_id = o.id) t
  where m.user_id = v_uid and m.role = 'owner'
  order by o.name, o.id;

  return query
  select 'Negocio del que solo sale'::text, o.name,
    format('Su rol: %s. El negocio y sus datos se quedan.',
           case m.role when 'admin' then 'Administrador' else 'Miembro' end)
  from public.organization_members m
  join public.organizations o on o.id = m.organization_id
  where m.user_id = v_uid and m.role <> 'owner'
  order by o.name, o.id;

  select count(*) into v_owned from public.organization_members m where m.user_id = v_uid and m.role = 'owner';
  item := 'Para confirmar';
  name := 'Negocios que se borran: ' || v_owned;
  detail := format('Escribe %s en el paso siguiente.', v_owned);
  return next;
end;
$$;

comment on function private.account_deletion_preview(text) is
  'Muestra qué borraría private.delete_account() con ese correo, sin cambiar nada. OPERACION-PILOTO.md §5.';

-- ── Borrado ─────────────────────────────────────────────────────────────────
create or replace function private.delete_account(
  p_email text,
  p_organizations_to_delete integer,
  p_reason text
)
returns table (folio bigint, organizations_deleted integer, memberships_removed integer)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_uid uuid;
  v_uid_text text;
  v_owned uuid[];
  v_other uuid[];
  v_invitations uuid[];
  v_audit_mark bigint;
  v_folio bigint;
  -- Columnas que apuntan a una cuenta y que la base pone en null al borrarla.
  v_ref_columns text[] := array['created_by', 'deleted_by', 'owner_id', 'completed_by', 'invited_by',
                                'accepted_by', 'assigned_by', 'actor_id'];
begin
  if p_reason is null or p_reason not in ('arco_request', 'test_account') then
    raise exception 'El motivo debe ser ''arco_request'' (solicitud de cancelación) o ''test_account'' (cuenta de prueba).';
  end if;
  if p_organizations_to_delete is null then
    raise exception 'Escribe cuántos negocios se borran, como lo dice la vista previa.';
  end if;

  -- Un borrado a la vez.
  perform pg_advisory_xact_lock(hashtextextended('cierreflow.delete_account', 0));

  select u.id into v_uid from auth.users u where lower(u.email) = v_email for update;
  if v_uid is null then
    raise exception 'No hay ninguna cuenta con el correo %.', v_email using errcode = 'P0002';
  end if;
  v_uid_text := v_uid::text;

  -- Sus membresías, bloqueadas: nadie le transfiere ni le quita un negocio mientras tanto.
  perform 1 from public.organization_members m where m.user_id = v_uid for update;
  select coalesce(array_agg(m.organization_id) filter (where m.role = 'owner'), '{}'),
         coalesce(array_agg(m.organization_id) filter (where m.role <> 'owner'), '{}')
    into v_owned, v_other
  from public.organization_members m where m.user_id = v_uid;

  if cardinality(v_owned) <> p_organizations_to_delete then
    raise exception 'La vista previa ya no coincide: se borrarían % % y escribiste %. Vuelve a revisar la vista previa.',
      cardinality(v_owned), case when cardinality(v_owned) = 1 then 'negocio' else 'negocios' end,
      p_organizations_to_delete;
  end if;

  -- Invitaciones a su correo (o que ella aceptó) en los negocios que se quedan.
  select coalesce(array_agg(i.id), '{}') into v_invitations
  from public.organization_invitations i
  where (i.email_normalized = v_email or i.accepted_by = v_uid)
    and i.organization_id <> all (v_owned);

  -- 1. Sus negocios, con todo lo que tienen. La bitácora de un negocio borrado se borra con él.
  delete from public.organizations o where o.id = any (v_owned);

  v_audit_mark := coalesce((select max(a.id) from public.audit_logs a), 0);

  -- 2. Invitaciones a su correo en los demás negocios.
  delete from public.organization_invitations i where i.id = any (v_invitations);

  -- 3. Sale de los demás negocios (sus invitaciones pendientes ahí se cancelan solas, por trigger).
  delete from public.organization_members m where m.user_id = v_uid;

  -- 4. Sus datos personales en las bitácoras de los negocios que se quedan.
  update public.audit_logs a set subject_label = 'Cuenta eliminada'
  where (a.table_name = 'organization_members' and a.record_id = v_uid_text)
     or (a.table_name = 'organization_invitations' and a.record_id = any (v_invitations::text[]));
  update public.audit_logs a set record_id = 'cuenta-eliminada'
  where a.table_name = 'organization_members' and a.record_id = v_uid_text;
  update public.audit_logs a set actor_label = 'Cuenta eliminada' where a.actor_id = v_uid;
  update public.audit_logs a
  set changes = (
    select coalesce(jsonb_object_agg(e.key,
      case
        when jsonb_typeof(e.value) = 'array' then
          (select jsonb_agg(case when x.value = to_jsonb(v_uid_text) then 'null'::jsonb else x.value end
                            order by x.ord)
           from jsonb_array_elements(e.value) with ordinality as x(value, ord))
        when e.value = to_jsonb(v_uid_text) then 'null'::jsonb
        else e.value
      end), '{}'::jsonb)
    from jsonb_each(a.changes) as e)
  where a.changes::text like '%' || v_uid_text || '%';
  update public.usage_events e set metadata = e.metadata - 'record_id'
  where e.metadata ->> 'record_id' = v_uid_text;

  -- 5. Su rastro en Auth y la cuenta. GoTrue guarda su correo en la bitácora de Auth.
  delete from auth.audit_log_entries l
  where l.payload ->> 'actor_id' = v_uid_text
     or l.payload ->> 'actor_username' = v_email
     or l.payload -> 'traits' ->> 'user_id' = v_uid_text
     or lower(l.payload -> 'traits' ->> 'user_email') = v_email;
  delete from auth.flow_state f where f.user_id = v_uid;
  delete from auth.refresh_tokens r where r.user_id = v_uid_text;
  delete from auth.users u where u.id = v_uid;

  -- Lo que el borrado mismo escribió en la bitácora como efecto secundario: los `set null` de las columnas que
  -- apuntaban a la cuenta y el borrado de las invitaciones a su correo. Se quedan "Quitó a Cuenta eliminada del
  -- equipo" y las invitaciones que ella había creado y que se cancelaron. Puede ser en cualquier negocio que se
  -- queda, no solo en los suyos: una invitación a su correo o algo que creó en un negocio del que ya había salido.
  delete from public.audit_logs a
  where a.id > v_audit_mark
    and a.actor_id is null
    and ((a.action = 'update'
          and not exists (select 1 from jsonb_object_keys(a.changes) as k where k <> all (v_ref_columns)))
         or (a.action = 'delete' and a.table_name = 'organization_invitations'
             and a.record_id = any (v_invitations::text[])));

  -- 6. El registro mínimo.
  insert into public.account_deletions (reason, organizations_deleted, memberships_removed)
  values (p_reason, cardinality(v_owned), cardinality(v_other))
  returning id into v_folio;

  folio := v_folio;
  organizations_deleted := cardinality(v_owned);
  memberships_removed := cardinality(v_other);
  return next;
end;
$$;

comment on function private.delete_account(text, integer, text) is
  'Borra una cuenta, los negocios donde es la dueña (con todos sus datos) y su rastro personal; la quita de los '
  'demás negocios. Registra la cancelación en account_deletions sin datos personales. OPERACION-PILOTO.md §5.';

revoke all on function private.account_deletion_preview(text) from public, anon, authenticated;
revoke all on function private.delete_account(text, integer, text) from public, anon, authenticated;
