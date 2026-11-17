-- Base de seguridad: esquema privado, privilegios por defecto y triggers genéricos.
-- docs/SECURITY.md §2 y docs/DATABASE.md §2, §4.3.

-- ── Esquema privado (no expuesto por la Data API) ───────────────────────────
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
-- authenticated necesita USAGE para que las políticas llamen a las funciones auxiliares.
grant usage on schema private to authenticated, service_role;

-- ── Nada queda expuesto por accidente ───────────────────────────────────────
-- Supabase deja privilegios por defecto para anon/authenticated/service_role en public.
-- Se revocan todos: cada tabla, secuencia y función recibe GRANT explícitos en su migración.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated, service_role;
alter default privileges for role postgres in schema private
  revoke all on functions from anon, authenticated, service_role;
-- EXECUTE a PUBLIC es un privilegio por defecto global (no por esquema).
alter default privileges for role postgres revoke execute on functions from public;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

-- ── Triggers genéricos ──────────────────────────────────────────────────────

-- Mantiene updated_at.
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Impide cambiar las columnas recibidas como argumentos (organization_id, created_by, …).
-- Aplica a cualquier rol, incluida la llave secreta. Única excepción: cuando se borra una cuenta,
-- la FK `on delete set null` de created_by / invited_by pone null; eso se permite solo si el
-- perfil referido ya no existe.
create function private.prevent_immutable_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_column text;
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
begin
  foreach v_column in array tg_argv loop
    if (v_new -> v_column) is distinct from (v_old -> v_column) then
      if v_column in ('created_by', 'invited_by')
         and jsonb_typeof(v_new -> v_column) = 'null'
         and not exists (select 1 from public.profiles where id = (v_old ->> v_column)::uuid) then
        continue;
      end if;
      raise exception 'El campo % no se puede modificar.', v_column
        using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;

revoke all on function private.set_updated_at() from public;
revoke all on function private.prevent_immutable_changes() from public;
