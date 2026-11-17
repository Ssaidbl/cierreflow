-- RPC públicas. docs/DATABASE.md §4.2 y docs/SECURITY.md §3 (justificación de cada security definer).
-- Errores: 42501 = sin permiso; 22023 = dato inválido; P0001 = regla de negocio. Mensajes en español,
-- listos para mostrarse en la interfaz.

-- ── create_organization ─────────────────────────────────────────────────────
-- definer: inserta en organization_members y organization_subscriptions, donde el usuario no tiene
-- privilegio de INSERT. Todo en una transacción. Máximo 2 organizaciones como owner por usuario
-- (decisión del usuario, 2026-11-17).
create function public.create_organization(p_name text)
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

  -- Evita que dos llamadas simultáneas rebasen el límite.
  perform pg_advisory_xact_lock(hashtextextended('cierreflow.create_organization.' || v_uid, 0));
  if (select count(*) from public.organization_members where user_id = v_uid and role = 'owner') >= 2 then
    raise exception 'Ya eres propietario de 2 negocios, el máximo permitido.';
  end if;

  select id into v_plan_id from public.plans where code = 'free' and is_active;
  if v_plan_id is null then
    raise exception 'No hay un plan disponible. Intenta más tarde.';
  end if;

  insert into public.organizations (name, created_by) values (v_name, v_uid) returning id into v_org_id;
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

-- ── change_member_role ──────────────────────────────────────────────────────
-- definer: `role` no tiene privilegio de UPDATE para nadie. Solo el owner de ESA organización,
-- y solo entre admin y member (el owner cambia con transfer_ownership).
create function public.change_member_role(p_organization_id uuid, p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_current_role text;
begin
  if v_uid is null or not exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id and user_id = v_uid and role = 'owner'
  ) then
    raise exception 'Solo el propietario puede cambiar roles.' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('admin', 'member') then
    raise exception 'El rol debe ser admin o member.' using errcode = '22023';
  end if;

  select role into v_current_role from public.organization_members
  where organization_id = p_organization_id and user_id = p_user_id
  for update;
  if v_current_role is null then
    raise exception 'Esa persona no es miembro del negocio.';
  end if;
  if v_current_role = 'owner' then
    raise exception 'Para cambiar al propietario, transfiere la propiedad.';
  end if;

  update public.organization_members set role = p_role
  where organization_id = p_organization_id and user_id = p_user_id;
end;
$$;

-- ── transfer_ownership ──────────────────────────────────────────────────────
-- definer por la misma razón. Intercambia los roles en un solo UPDATE: el destino queda como owner
-- y el owner actual como admin.
create function public.transfer_ownership(p_organization_id uuid, p_new_owner_id uuid)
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

  insert into public.audit_logs (organization_id, actor_id, action, table_name, record_id, changes)
  values (p_organization_id, v_uid, 'ownership_transfer', 'organization_members', p_new_owner_id::text,
          jsonb_build_object('owner', jsonb_build_array(v_uid, p_new_owner_id)));
end;
$$;

-- ── create_invitation ───────────────────────────────────────────────────────
-- invoker: la RLS de organization_invitations decide quién invita y a qué rol. Aquí solo se validan
-- los datos, se dan mensajes claros y se cuida el límite de miembros (miembros + invitaciones vigentes).
-- Devuelve el token una sola vez; en la base de datos solo queda su hash.
create function public.create_invitation(p_organization_id uuid, p_email text, p_role text default 'member')
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := lower(trim(p_email));
  v_limit integer;
  v_used integer;
  v_pending record;
  v_token text;
begin
  if v_uid is null or not private.has_org_role(p_organization_id, array['owner', 'admin']) then
    raise exception 'No tienes permiso para invitar miembros a este negocio.' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('admin', 'member') then
    raise exception 'El rol de la invitación debe ser admin o member.' using errcode = '22023';
  end if;
  if p_role = 'admin' and not private.has_org_role(p_organization_id, array['owner']) then
    raise exception 'Solo el propietario puede invitar administradores.' using errcode = '42501';
  end if;
  if v_email is null or char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'El correo no es válido.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.organization_members m join public.profiles p on p.id = m.user_id
    where m.organization_id = p_organization_id and lower(p.email) = v_email
  ) then
    raise exception 'Esa persona ya es miembro del negocio.';
  end if;

  select id, expires_at into v_pending from public.organization_invitations
  where organization_id = p_organization_id and email_normalized = v_email
    and accepted_at is null and revoked_at is null;
  if found then
    if v_pending.expires_at > now() then
      raise exception 'Ya hay una invitación vigente para ese correo.';
    end if;
    -- La vencida se cancela para poder enviar una nueva.
    update public.organization_invitations set revoked_at = now() where id = v_pending.id;
  end if;

  select p.max_members into v_limit
  from public.organization_subscriptions s join public.plans p on p.id = s.plan_id
  where s.organization_id = p_organization_id;
  select (select count(*) from public.organization_members where organization_id = p_organization_id)
       + (select count(*) from public.organization_invitations
          where organization_id = p_organization_id and accepted_at is null and revoked_at is null
            and expires_at > now())
    into v_used;
  if v_limit is not null and v_used >= v_limit then
    raise exception 'Tu plan permite hasta % miembros, contando las invitaciones pendientes.', v_limit;
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.organization_invitations (organization_id, email, role, token_hash)
  values (p_organization_id, v_email, p_role, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'));

  return v_token;
end;
$$;

-- ── get_invitation ──────────────────────────────────────────────────────────
-- definer: quien abre el enlace todavía no es miembro (puede ser anon). Con un token vigente
-- devuelve solo el nombre del negocio, el rol y la vigencia; con cualquier otro, nada.
create function public.get_invitation(p_token text)
returns table (organization_name text, role text, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name, i.role, i.expires_at
  from public.organization_invitations i
  join public.organizations o on o.id = i.organization_id
  where p_token is not null
    and i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now();
$$;

-- ── accept_invitation ───────────────────────────────────────────────────────
-- definer: crea la membresía (nadie tiene INSERT directo) tras validar token, vigencia, revocación,
-- correo confirmado y que el correo coincida. El trigger de límites vuelve a validar el plan.
create function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_invitation public.organization_invitations;
  v_user_email text;
  v_confirmed_at timestamptz;
begin
  if v_uid is null then
    raise exception 'Debes iniciar sesión.' using errcode = '42501';
  end if;

  select * into v_invitation from public.organization_invitations
  where p_token is not null and token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  for update;
  if not found then
    raise exception 'La invitación no es válida.';
  end if;
  if v_invitation.accepted_at is not null then
    raise exception 'Esta invitación ya fue usada.';
  end if;
  if v_invitation.revoked_at is not null then
    raise exception 'Esta invitación fue cancelada.';
  end if;
  if v_invitation.expires_at <= now() then
    raise exception 'Esta invitación venció. Pide una nueva.';
  end if;

  select email, email_confirmed_at into v_user_email, v_confirmed_at from auth.users where id = v_uid;
  if v_confirmed_at is null then
    raise exception 'Confirma tu correo antes de aceptar la invitación.';
  end if;
  if lower(trim(v_user_email)) is distinct from v_invitation.email_normalized then
    raise exception 'Esta invitación es para otro correo.';
  end if;
  if exists (
    select 1 from public.organization_members
    where organization_id = v_invitation.organization_id and user_id = v_uid
  ) then
    raise exception 'Ya perteneces a este negocio.';
  end if;

  insert into public.organization_members (organization_id, user_id, role, invited_by)
  values (v_invitation.organization_id, v_uid, v_invitation.role, v_invitation.invited_by);

  update public.organization_invitations
  set accepted_at = now(), accepted_by = v_uid
  where id = v_invitation.id;

  return v_invitation.organization_id;
end;
$$;

-- ── Privilegios ─────────────────────────────────────────────────────────────
revoke all on function public.create_organization(text) from public, anon;
revoke all on function public.change_member_role(uuid, uuid, text) from public, anon;
revoke all on function public.transfer_ownership(uuid, uuid) from public, anon;
revoke all on function public.create_invitation(uuid, text, text) from public, anon;
revoke all on function public.get_invitation(text) from public;
revoke all on function public.accept_invitation(text) from public, anon;

grant execute on function public.create_organization(text) to authenticated;
grant execute on function public.change_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.transfer_ownership(uuid, uuid) to authenticated;
grant execute on function public.create_invitation(uuid, text, text) to authenticated;
grant execute on function public.get_invitation(text) to anon, authenticated;
grant execute on function public.accept_invitation(text) to authenticated;
