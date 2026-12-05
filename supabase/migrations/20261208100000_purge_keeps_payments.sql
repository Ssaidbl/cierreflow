-- La papelera ya no borra pagos. Antes, al vaciar la papelera (30 días) se borraba la oportunidad y, por las FK
-- `on delete cascade`, sus cobros y pagos de CoDi: el negocio perdía el registro de dinero que sí recibió. Ahora
-- private.purge_trash se salta las oportunidades con un pago de los últimos 5 años (plazo para conservar la
-- contabilidad) y los contactos de esas oportunidades (leads.contact_id es obligatorio). Siguen en la papelera:
-- se pueden restaurar y nadie del equipo las ve. Pasados 5 años desde el último pago, se borran como lo demás.
-- Misma firma, mismos permisos (solo pg_cron como postgres).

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
  where (l.deleted_at < v_limit
         or l.contact_id in (select c.id from public.contacts c where c.deleted_at < v_limit))
    and not exists (select 1 from public.payments p
                    where p.organization_id = l.organization_id and p.lead_id = l.id
                      and p.paid_at >= p_now - interval '5 years');
  get diagnostics v_leads = row_count;

  -- Un contacto cuya oportunidad se conservó (por sus pagos) se conserva con ella.
  delete from public.contacts c
  where c.deleted_at < v_limit
    and not exists (select 1 from public.leads l
                    where l.organization_id = c.organization_id and l.contact_id = c.id);
  get diagnostics v_contacts = row_count;

  return jsonb_build_object('contacts', v_contacts, 'leads', v_leads);
end;
$$;

comment on function private.purge_trash(timestamptz) is
  'Borra definitivamente lo que lleva más de 30 días en la papelera (contactos con sus oportunidades, y '
  'oportunidades), con sus notas y tareas, salvo las oportunidades con un pago de CoDi de los últimos 5 años y '
  'sus contactos. La ejecuta pg_cron a diario.';
