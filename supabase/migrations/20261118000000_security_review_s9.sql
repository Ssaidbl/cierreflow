-- Revisión de seguridad independiente (sesión 9). docs/SECURITY.md §3 y §8.

-- ── Hallazgo S9-1: el máximo de 2 negocios como propietario se saltaba al transferir ──
-- create_organization impide ser owner de más de 2 negocios (decisión del usuario, 2026-11-17), pero
-- transfer_ownership no lo revisaba: alguien con 2 negocios podía recibir la propiedad de un tercero (y de
-- más). Igual que en 20261117230000, más esa validación. Usa el mismo bloqueo por usuario que
-- create_organization, así que crear un negocio y recibir uno al mismo tiempo no rebasan el máximo.
-- El mensaje solo lo ve el owner actual y solo sobre alguien que ya es miembro de su negocio (para cualquier
-- otra persona responde "no es miembro", como antes).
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

  perform pg_advisory_xact_lock(hashtextextended('cierreflow.create_organization.' || p_new_owner_id, 0));
  if (select count(*) from public.organization_members where user_id = p_new_owner_id and role = 'owner') >= 2 then
    raise exception 'Esa persona ya es propietaria de 2 negocios, el máximo permitido.';
  end if;

  update public.organization_members
  set role = case when user_id = p_new_owner_id then 'owner' else 'admin' end
  where organization_id = p_organization_id and user_id in (v_uid, p_new_owner_id);
end;
$$;
