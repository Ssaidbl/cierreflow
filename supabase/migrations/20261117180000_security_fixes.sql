-- Correcciones de la revisión de seguridad (2026-11-17). docs/SECURITY.md §3 y §7.

-- ── Hallazgo 1: enforce_plan_limits no responde sobre organizaciones ajenas ──
-- Los triggers BEFORE se ejecutan ANTES que el WITH CHECK de la RLS. Como esta función es
-- security definer, leía el plan de cualquier organización y respondía "Tu plan permite hasta 1 embudo."
-- a quien no era miembro: revelaba que la organización existe, su límite y que estaba llena.
-- Ahora, antes de tomar el bloqueo y de leer el plan, verifica el rol de quien inserta en ESA organización
-- y, si no lo tiene, responde exactamente lo mismo que la RLS (42501).
--
-- organization_members no necesita la verificación: nadie tiene INSERT directo; solo insertan las RPC
-- security definer (create_organization, accept_invitation), y quien acepta una invitación todavía no es miembro.
-- Sin usuario (auth.uid() null) quien inserta es el servidor: migraciones, seed o la llave secreta.
-- Al agregar límites de contactos u oportunidades: verificar private.is_org_member (ahí insertan los members).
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
  if tg_table_name = 'pipelines'
     and (select auth.uid()) is not null
     and not private.has_org_role(new.organization_id, array['owner', 'admin']) then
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
  end if;
  return new;
end;
$$;

-- ── Invitaciones de quien sale del negocio ──────────────────────────────────
-- Cuando una persona sale o es removida de un negocio (o se borra su cuenta), sus invitaciones
-- pendientes en ESE negocio se revocan (decisión del usuario, 2026-11-17). Cambiar de rol no las revoca.
-- security definer: quien sale es un member o admin que, después del DELETE, ya no pasa la RLS de
-- organization_invitations (y un member nunca tuvo permiso de UPDATE ahí). Solo revoca; no devuelve datos.
create function private.revoke_invitations_of_departed_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- En un borrado en cascada de la organización, sus invitaciones también se borran.
  if not exists (select 1 from public.organizations where id = old.organization_id) then
    return null;
  end if;

  update public.organization_invitations
  set revoked_at = now()
  where organization_id = old.organization_id
    and invited_by = old.user_id
    and accepted_at is null
    and revoked_at is null;
  return null;
end;
$$;

revoke all on function private.revoke_invitations_of_departed_member() from public, anon, authenticated;

create trigger revoke_invitations_of_departed_member after delete on public.organization_members
  for each row execute function private.revoke_invitations_of_departed_member();

-- Al borrar una cuenta, la FK `on delete set null` pone invited_by = null en sus invitaciones ANTES de que
-- el trigger anterior las busque. Este trigger BEFORE DELETE en profiles corre antes de las cascadas y
-- revoca sus invitaciones pendientes en todos sus negocios. security definer por la misma razón.
create function private.revoke_invitations_of_deleted_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.organization_invitations
  set revoked_at = now()
  where invited_by = old.id
    and accepted_at is null
    and revoked_at is null;
  return old;
end;
$$;

revoke all on function private.revoke_invitations_of_deleted_account() from public, anon, authenticated;

create trigger revoke_invitations_of_deleted_account before delete on public.profiles
  for each row execute function private.revoke_invitations_of_deleted_account();
