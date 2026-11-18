-- Papelera a 30 días y usage_events a 12 meses (auditoría de cumplimiento, 2026-11-18). Mismo mecanismo que la
-- bitácora (20261118100000_audit_log_retention.sql): funciones en `private`, security invoker, ejecutadas por
-- pg_cron como `postgres` (dueño de las tablas). Nadie más tiene EXECUTE y `private` no está expuesto en la API.
--
-- Papelera: un contacto u oportunidad que lleva MÁS de 30 días en la papelera se borra definitivamente, con lo
-- que cuelga de él (notas, tareas y sus responsables, por las FK `on delete cascade`). Un contacto se borra con
-- todas sus oportunidades: las abiertas ya no pueden existir (no se manda a la papelera un contacto con
-- oportunidades abiertas) y las cerradas no se pueden quedar sin contacto (`leads.contact_id` es obligatorio).
-- La interfaz lo avisa al eliminar y en la papelera. La bitácora registra cada borrado definitivo (sin quién:
-- lo hace el sistema; sin valores personales: S9-3).
--
-- usage_events: eventos de uso del plan (quién creó qué y cuándo). 12 meses, igual que la bitácora.

create or replace function private.purge_trash(p_now timestamptz default now())
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_limit timestamptz := p_now - interval '30 days';
  v_leads integer;
  v_contacts integer;
begin
  delete from public.leads l
  where l.deleted_at < v_limit
     or l.contact_id in (select c.id from public.contacts c where c.deleted_at < v_limit);
  get diagnostics v_leads = row_count;

  delete from public.contacts where deleted_at < v_limit;
  get diagnostics v_contacts = row_count;

  return jsonb_build_object('contacts', v_contacts, 'leads', v_leads);
end;
$$;

comment on function private.purge_trash(timestamptz) is
  'Borra definitivamente lo que lleva más de 30 días en la papelera (contactos con sus oportunidades, y '
  'oportunidades), con sus notas y tareas. La ejecuta pg_cron a diario.';

create or replace function private.purge_usage_events(p_now timestamptz default now())
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.usage_events where occurred_at < p_now - interval '12 months';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

comment on function private.purge_usage_events(timestamptz) is
  'Borra los eventos de uso con más de 12 meses. La ejecuta pg_cron a diario.';

revoke all on function private.purge_trash(timestamptz) from public, anon, authenticated;
revoke all on function private.purge_usage_events(timestamptz) from public, anon, authenticated;

-- Todos los días, después de la bitácora (09:17 UTC): 09:27 y 09:37 UTC (03:27 y 03:37 de la Ciudad de México).
-- cron.schedule con el mismo nombre actualiza el trabajo si ya existe.
select cron.schedule('cierreflow-purge-trash', '27 9 * * *', 'select private.purge_trash()');
select cron.schedule('cierreflow-purge-usage-events', '37 9 * * *', 'select private.purge_usage_events()');

comment on table public.usage_events is
  'Eventos de uso del plan, por triggers. Se conservan 12 meses: private.purge_usage_events() con pg_cron.';
