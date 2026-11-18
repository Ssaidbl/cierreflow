-- Bitácora a 12 meses (sesión 9B). El aviso de privacidad (/privacidad) dice que la bitácora de cambios se
-- conserva 12 meses: esta migración lo cumple. pg_cron viene incluido en Supabase (también en el plan Free) y
-- en Supabase local.

create extension if not exists pg_cron with schema pg_catalog;

-- Borra los registros con más de 12 meses. `p_now` existe para probarla con una fecha fija (pgTAP 930).
-- security INVOKER: la ejecuta pg_cron como `postgres`, dueño de audit_logs. Nadie más tiene EXECUTE y el
-- esquema private no está expuesto en la API.
create or replace function private.purge_audit_logs(p_now timestamptz default now())
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.audit_logs
  where created_at < p_now - interval '12 months';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

comment on function private.purge_audit_logs(timestamptz) is
  'Borra la bitácora con más de 12 meses (aviso de privacidad). La ejecuta pg_cron a diario.';

revoke all on function private.purge_audit_logs(timestamptz) from public, anon, authenticated;

-- Todos los días a las 09:17 UTC (03:17 de la Ciudad de México). cron.schedule con el mismo nombre actualiza
-- el trabajo si ya existe, así que la migración se puede aplicar en cualquier base.
select cron.schedule(
  'cierreflow-purge-audit-logs',
  '17 9 * * *',
  'select private.purge_audit_logs()'
);

comment on table public.audit_logs is
  'Solo inserción, por triggers. Se conserva 12 meses: private.purge_audit_logs() con pg_cron (sesión 9B).';
