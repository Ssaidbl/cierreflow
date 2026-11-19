-- Preparación del piloto: seguimiento por WhatsApp con enlaces, captura rápida y plantillas por giro (2026-11-18).
-- docs/DATABASE.md §3.18–3.21 y §4.7; docs/SECURITY.md §3, §4 y §6; docs/PLANTILLAS-GIRO.md.
--
--   1. Catálogo de giros (business_sectors) con sus etapas y plantillas de mensaje (sector_message_templates).
--      organizations.sector guarda el giro del negocio.
--   2. Plantillas de mensaje por negocio (message_templates): Owner y Admin las administran; todos las usan.
--   3. WhatsApp con enlaces wa.me (sin API, sin envío automático): la persona confirma que lo envió y queda una
--      actividad `whatsapp` con metadata {"via": "wa_link"}. CierreFlow no puede confirmar el envío.
--      lead_list y task_list exponen el teléfono y el nombre del contacto para armar el enlace.
--   4. import_contacts: importación de contactos (CSV/Excel leídos en el navegador, por partes de 200 filas, cada
--      parte en una transacción; una fila marcada con duplicate_of_row repite otra de una parte anterior), sin
--      duplicados, respetando el límite del plan, segura ante doble clic y con un registro por parte en la
--      bitácora, solo con conteos (contact_imports guarda el resultado sin datos personales).
--   5. quick_add_lead: "Agregar rápido" crea el contacto y su oportunidad en un paso (atómico).
--   6. create_organization recibe el giro y precarga sus etapas y plantillas; apply_sector_template aplica la
--      plantilla del giro a un negocio que ya existe, sin quitar etapas con oportunidades.

-- ── 1. Catálogo de giros ────────────────────────────────────────────────────
create table public.business_sectors (
  code text primary key check (code ~ '^[a-z_]{2,40}$'),
  name text not null check (char_length(name) between 1 and 60),
  description text not null check (char_length(description) <= 300),
  stages text[] not null check (cardinality(stages) between 1 and 8 and array_position(stages, null) is null),
  sort_order smallint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.business_sectors is
  'Giros con su embudo sugerido (solo etapas abiertas, en orden; Ganado y Perdido se agregan siempre). '
  'Catálogo global: solo lectura para authenticated, se cambia con migraciones. docs/PLANTILLAS-GIRO.md.';

create trigger set_updated_at before update on public.business_sectors
  for each row execute function private.set_updated_at();

alter table public.business_sectors enable row level security;
create policy business_sectors_select on public.business_sectors
  for select to authenticated using (true);
revoke all on table public.business_sectors from public, anon, authenticated;
grant select on table public.business_sectors to authenticated;

create table public.sector_message_templates (
  sector_code text not null references public.business_sectors (code) on delete cascade,
  template_key text not null
    check (template_key in ('first_contact', 'quote_follow_up', 'appointment_reminder', 'reactivation', 'thanks')),
  name text not null check (char_length(name) between 1 and 60 and name = trim(name)),
  body text not null check (char_length(trim(body)) between 1 and 1000),
  sort_order smallint not null,
  primary key (sector_code, template_key)
);

comment on table public.sector_message_templates is
  'Plantillas de mensaje sugeridas por giro. Se copian a message_templates al crear el negocio o al aplicar la '
  'plantilla del giro. Solo lectura para authenticated. docs/PLANTILLAS-GIRO.md.';

alter table public.sector_message_templates enable row level security;
create policy sector_message_templates_select on public.sector_message_templates
  for select to authenticated using (true);
revoke all on table public.sector_message_templates from public, anon, authenticated;
grant select on table public.sector_message_templates to authenticated;

insert into public.business_sectors (code, name, description, stages, sort_order) values
  ('auto_repair', 'Taller automotriz', 'Talleres mecánicos, eléctricos, de hojalatería y pintura.',
   array['Nuevo', 'Diagnóstico', 'Cotización enviada', 'Autorizado', 'En reparación'], 1),
  ('aesthetic_clinic', 'Clínica estética', 'Clínicas y consultorios de tratamientos estéticos.',
   array['Nuevo', 'Valoración agendada', 'Valoración realizada', 'Cotización enviada', 'Tratamiento agendado'], 2),
  ('barbershop', 'Barbería', 'Barberías y estéticas con citas.',
   array['Nuevo', 'Cita agendada', 'Cita confirmada'], 3),
  ('gym', 'Gimnasio', 'Gimnasios, estudios y clases.',
   array['Nuevo', 'Clase de prueba agendada', 'Clase de prueba tomada', 'Plan ofrecido'], 4),
  ('agency', 'Agencia', 'Agencias de marketing, diseño, publicidad o desarrollo.',
   array['Nuevo', 'Reunión inicial', 'Propuesta enviada', 'Negociación'], 5),
  ('general', 'Servicios en general', 'Cualquier otro negocio de servicios.',
   array['Nuevo', 'Contactado', 'Cotización enviada', 'Negociación'], 6);

-- Mensajes: español de México, cortos, amables y sin prometer nada (docs/PLANTILLAS-GIRO.md).
insert into public.sector_message_templates (sector_code, template_key, name, body, sort_order) values
  ('auto_repair', 'first_contact', 'Primer contacto', 'Hola {nombre}, soy {responsable} de {negocio}. Cuéntame qué le pasa a tu auto o qué servicio necesitas y con gusto te ayudo.', 1),
  ('auto_repair', 'quote_follow_up', 'Seguimiento de cotización', 'Hola {nombre}, soy {responsable} de {negocio}. ¿Pudiste revisar la cotización de {servicio} por {monto}? Si tienes alguna duda, con gusto te la explico.', 2),
  ('auto_repair', 'appointment_reminder', 'Recordatorio de servicio', 'Hola {nombre}, te escribo de {negocio} para recordarte tu cita para el servicio de tu auto. ¿Me confirmas si sigue en pie o si necesitas cambiarla?', 3),
  ('auto_repair', 'reactivation', 'Reactivar cliente', 'Hola {nombre}, soy {responsable} de {negocio}. Hace tiempo que no te vemos por el taller. Si tu auto necesita algo, aquí estamos para ayudarte.', 4),
  ('auto_repair', 'thanks', 'Agradecimiento', 'Hola {nombre}, gracias por confiarnos tu auto en {negocio}. Si conoces a alguien que necesite un taller, nos encantaría que nos recomendaras.', 5),
  ('aesthetic_clinic', 'first_contact', 'Primer contacto', 'Hola {nombre}, le saluda {responsable} de {negocio}. Con gusto le doy la información que necesite. ¿Qué tratamiento le interesa?', 1),
  ('aesthetic_clinic', 'quote_follow_up', 'Seguimiento de cotización', 'Hola {nombre}, le saluda {responsable} de {negocio}. Quería saber si tiene alguna duda sobre la cotización de {servicio} por {monto}. Con gusto se la resuelvo.', 2),
  ('aesthetic_clinic', 'appointment_reminder', 'Recordatorio de cita', 'Hola {nombre}, le escribimos de {negocio} para recordarle su cita. ¿Nos confirma si podrá asistir o si prefiere cambiarla?', 3),
  ('aesthetic_clinic', 'reactivation', 'Reactivar cliente', 'Hola {nombre}, le saluda {responsable} de {negocio}. Hace tiempo que no sabemos de usted y queríamos saludarle. Si en algún momento le podemos ayudar, aquí estamos.', 4),
  ('aesthetic_clinic', 'thanks', 'Agradecimiento', 'Hola {nombre}, gracias por su confianza en {negocio}. Fue un gusto atenderle. Si conoce a alguien a quien le podamos ayudar, le agradeceríamos mucho su recomendación.', 5),
  ('barbershop', 'first_contact', 'Primer contacto', 'Hola {nombre}, soy {responsable} de {negocio}. Dime qué día te queda bien y vemos qué horario tenemos libre para atenderte.', 1),
  ('barbershop', 'quote_follow_up', 'Seguimiento de cotización', 'Hola {nombre}, soy {responsable} de {negocio}. Te escribo por lo que platicamos de {servicio} por {monto}. ¿Tienes alguna duda o quieres que agendemos?', 2),
  ('barbershop', 'appointment_reminder', 'Recordatorio de cita', 'Hola {nombre}, te escribo de {negocio} para recordarte tu cita. ¿Me confirmas si vienes o si necesitas cambiar el horario?', 3),
  ('barbershop', 'reactivation', 'Reactivar cliente', 'Hola {nombre}, ¿cómo estás? Soy {responsable} de {negocio}. Hace rato que no te vemos. Cuando quieras tu próximo corte, escríbeme y vemos un horario.', 4),
  ('barbershop', 'thanks', 'Agradecimiento', 'Gracias por venir a {negocio}, {nombre}. Fue un gusto atenderte. Si alguien te pregunta dónde te cortas el pelo, nos encantaría que nos recomendaras.', 5),
  ('gym', 'first_contact', 'Primer contacto', 'Hola {nombre}, soy {responsable} de {negocio}. Con gusto te platico de nuestras clases y planes. ¿Qué te gustaría lograr y qué horario te acomoda?', 1),
  ('gym', 'quote_follow_up', 'Seguimiento de plan', 'Hola {nombre}, soy {responsable} de {negocio}. ¿Qué te pareció la opción de {servicio} por {monto}? Si tienes alguna duda, con gusto te la resuelvo.', 2),
  ('gym', 'appointment_reminder', 'Recordatorio de clase', 'Hola {nombre}, te escribo de {negocio} para recordarte tu próxima clase. ¿Me confirmas si vienes o si necesitas cambiarla?', 3),
  ('gym', 'reactivation', 'Reactivar cliente', 'Hola {nombre}, soy {responsable} de {negocio}. Hace tiempo que no te vemos por aquí. Cuando quieras retomar, con gusto te ayudamos.', 4),
  ('gym', 'thanks', 'Agradecimiento', 'Gracias por entrenar con nosotros en {negocio}, {nombre}. Si alguien que conoces quiere empezar a entrenar, nos encantaría que nos recomendaras.', 5),
  ('agency', 'first_contact', 'Primer contacto', 'Hola {nombre}, soy {responsable} de {negocio}. Me encantaría conocer tu proyecto. ¿Me cuentas qué necesitas para ver cómo te podemos ayudar?', 1),
  ('agency', 'quote_follow_up', 'Seguimiento de propuesta', 'Hola {nombre}, soy {responsable} de {negocio}. ¿Pudiste revisar la propuesta de {servicio} por {monto}? Si tienes comentarios o dudas, con gusto los platicamos.', 2),
  ('agency', 'appointment_reminder', 'Recordatorio de reunión', 'Hola {nombre}, te escribo de {negocio} para recordarte nuestra reunión. ¿Me confirmas si sigue en pie o si prefieres cambiarla?', 3),
  ('agency', 'reactivation', 'Reactivar cliente', 'Hola {nombre}, soy {responsable} de {negocio}. Hace tiempo que no platicamos. Si tienes algún proyecto en mente, aquí estamos para escucharte.', 4),
  ('agency', 'thanks', 'Agradecimiento', 'Hola {nombre}, gracias por confiar en {negocio} para tu proyecto. Fue un gusto trabajar contigo. Si alguien que conoces busca apoyo parecido, te agradeceríamos mucho la recomendación.', 5),
  ('general', 'first_contact', 'Primer contacto', 'Hola {nombre}, soy {responsable} de {negocio}. Con gusto te ayudo con lo que necesites. ¿Me cuentas un poco más de lo que buscas?', 1),
  ('general', 'quote_follow_up', 'Seguimiento de cotización', 'Hola {nombre}, soy {responsable} de {negocio}. ¿Pudiste revisar la cotización de {servicio} por {monto}? Si tienes alguna duda, con gusto te la resuelvo.', 2),
  ('general', 'appointment_reminder', 'Recordatorio de cita', 'Hola {nombre}, te escribo de {negocio} para recordarte tu cita. ¿Me confirmas si sigue en pie o si necesitas cambiarla?', 3),
  ('general', 'reactivation', 'Reactivar cliente', 'Hola {nombre}, soy {responsable} de {negocio}. Hace tiempo que no sabemos de ti y queríamos saludarte. Si en algo te podemos ayudar, aquí estamos.', 4),
  ('general', 'thanks', 'Agradecimiento', 'Hola {nombre}, gracias por tu confianza en {negocio}. Fue un gusto atenderte. Si conoces a alguien a quien le podamos ayudar, te agradeceríamos mucho la recomendación.', 5);

-- ── 2. Giro del negocio ─────────────────────────────────────────────────────
-- `industry` (texto libre) se conserva con sus datos, pero la interfaz usa el giro.
alter table public.organizations
  add column sector text not null default 'general' references public.business_sectors (code);
create index organizations_sector_idx on public.organizations (sector);
comment on column public.organizations.sector is
  'Giro del negocio (business_sectors). Decide el embudo y las plantillas que se precargan; cambiarlo no cambia '
  'el embudo: para eso está apply_sector_template.';
grant update (sector) on table public.organizations to authenticated;

-- ── 3. Plantillas de mensaje por negocio ────────────────────────────────────
create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60 and name = trim(name)),
  body text not null check (char_length(trim(body)) between 1 and 1000),
  template_key text
    check (template_key in ('first_contact', 'quote_follow_up', 'appointment_reminder', 'reactivation', 'thanks')),
  -- De qué giro vino (con template_key). Así se pueden agregar los mensajes de otro giro sin chocar con los que ya
  -- hay: el negocio cambia de "Servicios en general" a "Barbería" y recibe también los de barbería.
  source_sector text references public.business_sectors (code),
  sort_order smallint not null default 100 check (sort_order between 0 and 1000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint message_templates_source_check check ((source_sector is null) = (template_key is null))
);

comment on table public.message_templates is
  'Plantillas de mensaje de WhatsApp del negocio. Owner y Admin las administran; todos los miembros las usan. '
  'Variables: {nombre} {negocio} {servicio} {monto} {responsable}. source_sector y template_key: de qué plantilla '
  'del giro vino (null = creada a mano).';

create unique index message_templates_org_name_key on public.message_templates (organization_id, lower(name));
create unique index message_templates_org_sector_key_key
  on public.message_templates (organization_id, source_sector, template_key) where source_sector is not null;
create index message_templates_source_sector_idx on public.message_templates (source_sector);
create index message_templates_created_by_idx on public.message_templates (created_by);

-- Máximo 50 por negocio (cuida el espacio del plan gratuito y la lista para elegir).
create function private.limit_message_templates()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.message_templates where organization_id = new.organization_id) >= 50 then
    raise exception 'Puedes tener hasta 50 plantillas de mensaje.';
  end if;
  return new;
end;
$$;
revoke all on function private.limit_message_templates() from public, anon, authenticated;

create trigger limit_message_templates before insert on public.message_templates
  for each row execute function private.limit_message_templates();
create trigger prevent_immutable_changes before update on public.message_templates
  for each row execute function private.prevent_immutable_changes('id', 'organization_id', 'template_key',
                                                                  'source_sector', 'created_by', 'created_at');
create trigger set_updated_at before update on public.message_templates
  for each row execute function private.set_updated_at();
create trigger audit_row_change after insert or update or delete on public.message_templates
  for each row execute function private.audit_row_change();

alter table public.message_templates enable row level security;
create policy message_templates_select on public.message_templates
  for select to authenticated using (private.is_org_member(organization_id));
create policy message_templates_insert on public.message_templates
  for insert to authenticated
  with check (private.has_org_role(organization_id, array['owner', 'admin'])
              and created_by = (select auth.uid()));
create policy message_templates_update on public.message_templates
  for update to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin']))
  with check (private.has_org_role(organization_id, array['owner', 'admin']));
create policy message_templates_delete on public.message_templates
  for delete to authenticated using (private.has_org_role(organization_id, array['owner', 'admin']));

revoke all on table public.message_templates from public, anon, authenticated;
grant select, delete on table public.message_templates to authenticated;
grant insert (organization_id, name, body, sort_order, template_key, source_sector)
  on table public.message_templates to authenticated;
grant update (name, body, sort_order) on table public.message_templates to authenticated;

-- Bitácora: el nombre de la plantilla como asunto; el texto no se copia (puede ser largo y alguien podría escribir
-- datos de un cliente). Igual que 20261118010000 más message_templates.
create or replace function private.redact_audit_changes(p_table_name text, p_changes jsonb)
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
    when p_table_name = 'message_templates' then
      coalesce((select jsonb_object_agg(k, case when k = 'body' then 'true'::jsonb else v end)
                from jsonb_each(p_changes) as e(k, v)), '{}'::jsonb)
    else p_changes
  end;
$$;

-- Igual que en 20261118010000_audit_and_search_privacy.sql, más el nombre de la plantilla como asunto.
CREATE OR REPLACE FUNCTION private.audit_row_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    when 'message_templates' then v_row ->> 'name'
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
$function$;


-- ── 4. Actividad "Mensaje de WhatsApp" ──────────────────────────────────────
-- Tipo `whatsapp` existente con metadata {"via": "wa_link"} (+ "template_name" opcional): la persona abrió WhatsApp
-- desde CierreFlow y dijo que envió el mensaje. Nadie más puede escribir metadata (salvo stage_change, por trigger).
alter table public.activities add constraint activities_metadata_shape_check check (
  type = 'stage_change'
  or metadata = '{}'::jsonb
  or (type = 'whatsapp'
      -- coalesce: sin "via" (o con via null) la comparación daría NULL y un CHECK con NULL deja pasar la fila.
      and coalesce(metadata ->> 'via', '') = 'wa_link'
      and (metadata - 'via' - 'template_name') = '{}'::jsonb
      and (not metadata ? 'template_name'
           or (jsonb_typeof(metadata -> 'template_name') = 'string'
               and char_length(metadata ->> 'template_name') between 1 and 60)))
);
grant insert (metadata) on table public.activities to authenticated;
comment on column public.activities.metadata is
  'stage_change: etapas de origen y destino (trigger). whatsapp: {"via":"wa_link","template_name"?} cuando la '
  'persona confirmó que envió el mensaje abierto con un enlace wa.me (CierreFlow no puede confirmar el envío). '
  'Las demás: {}.';

-- ── 5. Vistas con el teléfono del contacto ──────────────────────────────────
-- Columnas nuevas al final (create or replace view no permite cambiar las existentes).
create or replace view public.lead_list with (security_invoker = true) as
select l.id,
       l.organization_id,
       l.contact_id,
       l.pipeline_id,
       l.stage_id,
       l.title,
       l.value,
       l.next_follow_up_at,
       l.owner_id,
       l.status,
       l.stage_changed_at,
       l.closed_at,
       l.lost_reason,
       l.created_by,
       l.created_at,
       l.updated_at,
       l.deleted_at,
       l.deleted_by,
       c.display_name as contact_name,
       c.company_name as contact_company,
       translate(lower(l.title), 'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
                 'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc') || ' ' || coalesce(c.search_text, '') as search_text,
       c.phone as contact_phone,
       c.first_name as contact_first_name
from public.leads l
left join public.contacts c on c.organization_id = l.organization_id and c.id = l.contact_id;

create or replace view public.task_list with (security_invoker = true) as
select t.id,
       t.organization_id,
       t.title,
       t.description,
       t.due_at,
       t.status,
       t.priority,
       t.completed_at,
       t.completed_by,
       t.contact_id,
       t.lead_id,
       t.created_by,
       t.created_at,
       t.updated_at,
       coalesce(t.contact_id, l.contact_id) as related_contact_id,
       coalesce(c.display_name, lc.display_name) as contact_name,
       l.title as lead_title,
       l.status as lead_status,
       array(select a.user_id
             from public.task_assignments a
             where a.organization_id = t.organization_id and a.task_id = t.id
             order by a.created_at, a.user_id) as assignee_ids,
       coalesce(c.phone, lc.phone) as contact_phone,
       coalesce(c.first_name, lc.first_name) as contact_first_name
from public.tasks t
left join public.contacts c on c.organization_id = t.organization_id and c.id = t.contact_id
left join public.leads l on l.organization_id = t.organization_id and l.id = t.lead_id
left join public.contacts lc on lc.organization_id = l.organization_id and lc.id = l.contact_id
where (t.contact_id is null or c.deleted_at is null) and (t.lead_id is null or l.deleted_at is null);

-- ── 6. Importación de contactos ─────────────────────────────────────────────
alter table public.audit_logs drop constraint audit_logs_action_check;
alter table public.audit_logs add constraint audit_logs_action_check check (action in (
  'insert', 'update', 'delete', 'soft_delete', 'restore', 'role_change', 'ownership_transfer', 'member_join',
  'member_leave', 'member_remove', 'invitation_create', 'invitation_revoke', 'invitation_accept', 'contacts_import'));

create table public.contact_imports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  request_id uuid not null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  total_rows integer not null check (total_rows between 0 and 1000),
  imported integer not null check (imported >= 0),
  duplicates integer not null check (duplicates >= 0),
  invalid integer not null check (invalid >= 0),
  result jsonb not null check (jsonb_typeof(result) = 'object'),
  constraint contact_imports_request_id_key unique (organization_id, request_id)
);
create index contact_imports_created_by_idx on public.contact_imports (created_by);

comment on table public.contact_imports is
  'Una fila por importación de contactos (import_contacts): conteos y estado de cada fila del archivo, sin datos '
  'personales. request_id hace la importación segura ante doble clic. Solo la escribe la RPC.';

alter table public.contact_imports enable row level security;
create policy contact_imports_select on public.contact_imports
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin']));
revoke all on table public.contact_imports from public, anon, authenticated;
grant select on table public.contact_imports to authenticated;

-- Teléfono: quita espacios, guiones, puntos y paréntesis; el celular viejo de México (+52 1 + 10 dígitos) pierde el
-- "1". La interfaz ya normaliza con libphonenumber: esto es una segunda defensa para comparar duplicados.
create function private.normalize_phone_text(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when v is null or v = '' then null
    when v ~ '^\+521[0-9]{10}$' then '+52' || substr(v, 5)
    else v
  end
  from (select regexp_replace(trim(p_phone), '[\s().-]', '', 'g') as v) as x;
$$;
revoke all on function private.normalize_phone_text(text) from public, anon, authenticated;

create function public.import_contacts(
  p_organization_id uuid,
  p_rows jsonb,
  p_request_id uuid default null,
  p_dry_run boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_total integer;
  v_existing jsonb;
  v_item jsonb;
  v_row_num integer;
  v_first text;
  v_last text;
  v_company text;
  v_email text;
  v_phone text;
  v_source text;
  v_notes text;
  v_status text;
  v_field text;
  v_code text;
  v_of_row integer;
  v_seen_email jsonb := '{}'::jsonb;
  v_seen_phone jsonb := '{}'::jsonb;
  v_checked jsonb := '[]'::jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_ready integer := 0;
  v_imported integer := 0;
  v_duplicates integer := 0;
  v_invalid integer := 0;
  v_max integer;
  v_active integer;
  v_audit_mark bigint;
  v_ids uuid[] := '{}'::uuid[];
  v_contact_id uuid;
  v_constraint text;
  v_import_id uuid;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'Debes iniciar sesión.' using errcode = '42501';
  end if;
  if p_organization_id is null or not private.has_org_role(p_organization_id, array['owner', 'admin']) then
    raise exception 'Solo el propietario o un administrador puede importar contactos.' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 1000 then
    raise exception 'El archivo debe tener entre 1 y 1,000 filas con datos.' using errcode = '22023';
  end if;
  if not p_dry_run and p_request_id is null then
    raise exception 'Falta el identificador de la importación.' using errcode = '22023';
  end if;
  v_total := jsonb_array_length(p_rows);

  -- Una importación a la vez por negocio. En la real, también el candado del límite de contactos (el mismo que
  -- toma enforce_plan_limits): nadie más agrega contactos a este negocio hasta que termine, así que el conteo y la
  -- búsqueda de duplicados no cambian a mitad del camino.
  perform pg_advisory_xact_lock(hashtextextended('cierreflow.import_contacts.' || p_organization_id, 0));
  if not p_dry_run then
    perform pg_advisory_xact_lock(hashtextextended('cierreflow.plan_limit.contacts.' || p_organization_id, 0));
    select ci.result into v_existing from public.contact_imports ci
    where ci.organization_id = p_organization_id and ci.request_id = p_request_id;
    if v_existing is not null then
      return v_existing || jsonb_build_object('replayed', true);
    end if;
  end if;

  -- 1) Validar, normalizar y detectar duplicados.
  for v_item in select e.value from jsonb_array_elements(p_rows) as e loop
    v_status := 'ready';
    v_field := null;
    v_code := null;
    v_of_row := null;
    v_row_num := null;

    if jsonb_typeof(v_item) <> 'object' then
      v_status := 'invalid'; v_field := 'row'; v_code := 'invalid';
    else
      if jsonb_typeof(v_item -> 'row') = 'number' and (v_item ->> 'row') ~ '^[0-9]{1,7}$'
         and (v_item ->> 'row')::integer >= 1 then
        v_row_num := (v_item ->> 'row')::integer;
      end if;
      v_first := nullif(trim(v_item ->> 'first_name'), '');
      v_last := nullif(trim(v_item ->> 'last_name'), '');
      v_company := nullif(trim(v_item ->> 'company_name'), '');
      v_email := lower(nullif(trim(v_item ->> 'email'), ''));
      v_phone := private.normalize_phone_text(v_item ->> 'phone');
      v_source := nullif(trim(v_item ->> 'source'), '');
      v_notes := nullif(trim(v_item ->> 'notes'), '');

      if v_row_num is null then
        v_status := 'invalid'; v_field := 'row'; v_code := 'invalid';
      elsif v_item ? 'duplicate_of_row' then
        -- Repite el correo o el teléfono de una fila de OTRA parte del archivo: la encontró el navegador, que ve el
        -- archivo completo (la importación va por partes). Viene sin datos; aquí solo se cuenta y se reporta.
        v_status := 'duplicate_file';
        v_field := case v_item ->> 'duplicate_field' when 'email' then 'email' when 'phone' then 'phone' end;
        if jsonb_typeof(v_item -> 'duplicate_of_row') = 'number' and (v_item ->> 'duplicate_of_row') ~ '^[0-9]{1,7}$' then
          v_of_row := (v_item ->> 'duplicate_of_row')::integer;
        end if;
      elsif v_first is null then
        v_status := 'invalid'; v_field := 'first_name'; v_code := 'required';
      elsif char_length(v_first) > 100 then
        v_status := 'invalid'; v_field := 'first_name'; v_code := 'too_long';
      elsif char_length(v_last) > 100 then
        v_status := 'invalid'; v_field := 'last_name'; v_code := 'too_long';
      elsif char_length(v_company) > 150 then
        v_status := 'invalid'; v_field := 'company_name'; v_code := 'too_long';
      elsif char_length(v_notes) > 5000 then
        v_status := 'invalid'; v_field := 'notes'; v_code := 'too_long';
      elsif v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
        v_status := 'invalid'; v_field := 'email'; v_code := 'invalid';
      elsif v_phone is not null and v_phone !~ '^\+[1-9][0-9]{7,14}$' then
        v_status := 'invalid'; v_field := 'phone'; v_code := 'invalid';
      elsif v_source is not null
            and v_source not in ('referral', 'website', 'social_media', 'walk_in', 'phone', 'whatsapp', 'event', 'other') then
        v_status := 'invalid'; v_field := 'source'; v_code := 'invalid';
      elsif v_email is not null and exists (
              select 1 from public.contacts c
              where c.organization_id = p_organization_id and c.deleted_at is null and c.email_normalized = v_email) then
        v_status := 'duplicate_existing'; v_field := 'email';
      elsif v_phone is not null and exists (
              select 1 from public.contacts c
              where c.organization_id = p_organization_id and c.deleted_at is null and c.phone = v_phone) then
        v_status := 'duplicate_existing'; v_field := 'phone';
      elsif v_email is not null and v_seen_email ? v_email then
        v_status := 'duplicate_file'; v_field := 'email'; v_of_row := (v_seen_email ->> v_email)::integer;
      elsif v_phone is not null and v_seen_phone ? v_phone then
        v_status := 'duplicate_file'; v_field := 'phone'; v_of_row := (v_seen_phone ->> v_phone)::integer;
      end if;
    end if;

    if v_status = 'ready' then
      v_ready := v_ready + 1;
      if v_email is not null then
        v_seen_email := v_seen_email || jsonb_build_object(v_email, v_row_num);
      end if;
      if v_phone is not null then
        v_seen_phone := v_seen_phone || jsonb_build_object(v_phone, v_row_num);
      end if;
    end if;

    -- Lo que se inserta va aparte (con valores); lo que se devuelve nunca lleva valores.
    v_checked := v_checked || jsonb_build_array(jsonb_build_object(
      'status', v_status, 'row', v_row_num, 'field', v_field, 'code', v_code, 'of_row', v_of_row,
      'data', case when v_status = 'ready' then jsonb_build_object(
        'first_name', v_first, 'last_name', v_last, 'company_name', v_company, 'email', v_email,
        'phone', v_phone, 'source', v_source, 'notes', v_notes) end));
  end loop;

  -- 2) Límite del plan.
  select p.max_contacts into v_max
  from public.organization_subscriptions s
  join public.plans p on p.id = s.plan_id
  where s.organization_id = p_organization_id;
  select count(*) into v_active from public.contacts c
  where c.organization_id = p_organization_id and c.deleted_at is null;

  if not p_dry_run and v_max is not null and v_active + v_ready > v_max then
    raise exception 'Tu plan permite hasta % contactos. Tienes % y el archivo trae % nuevos: puedes importar % como máximo.',
      v_max, v_active, v_ready, greatest(v_max - v_active, 0);
  end if;

  -- 3) Insertar (solo en la importación real), fila por fila: un choque inesperado no detiene las demás.
  v_audit_mark := coalesce((select max(a.id) from public.audit_logs a), 0);
  for v_item in select e.value from jsonb_array_elements(v_checked) as e loop
    v_status := v_item ->> 'status';
    v_field := v_item ->> 'field';
    v_code := v_item ->> 'code';
    if v_status = 'ready' and not p_dry_run then
      begin
        insert into public.contacts (organization_id, first_name, last_name, email, phone, company_name, source, notes)
        values (p_organization_id, v_item #>> '{data,first_name}', v_item #>> '{data,last_name}',
                v_item #>> '{data,email}', v_item #>> '{data,phone}', v_item #>> '{data,company_name}',
                v_item #>> '{data,source}', v_item #>> '{data,notes}')
        returning id into v_contact_id;
        v_ids := v_ids || v_contact_id;
        v_status := 'imported';
      exception
        when unique_violation then
          get stacked diagnostics v_constraint = constraint_name;
          v_status := 'duplicate_existing';
          v_field := case v_constraint when 'contacts_org_email_unique' then 'email'
                                       when 'contacts_org_phone_unique' then 'phone' end;
        when check_violation then
          v_status := 'invalid'; v_field := null; v_code := 'invalid';
      end;
    end if;

    case v_status
      when 'imported' then v_imported := v_imported + 1;
      when 'duplicate_existing', 'duplicate_file' then v_duplicates := v_duplicates + 1;
      when 'invalid' then v_invalid := v_invalid + 1;
      else null;
    end case;

    v_rows := v_rows || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'row', (v_item ->> 'row')::integer, 'status', v_status, 'field', v_field, 'code', v_code,
      'of_row', (v_item ->> 'of_row')::integer)));
  end loop;

  v_result := jsonb_build_object(
    'import_id', null,
    'dry_run', p_dry_run,
    'replayed', false,
    'total_rows', v_total,
    'imported', v_imported,
    'ready', case when p_dry_run then v_ready else 0 end,
    'duplicates', v_duplicates,
    'invalid', v_invalid,
    'plan', jsonb_build_object('max_contacts', v_max, 'active_contacts', v_active, 'new_contacts', v_ready,
                               'exceeds', v_max is not null and v_active + v_ready > v_max),
    'rows', v_rows);

  if p_dry_run then
    return v_result;
  end if;

  -- 4) Registro de la importación y bitácora con solo conteos.
  v_import_id := gen_random_uuid();
  v_result := v_result || jsonb_build_object('import_id', v_import_id);
  insert into public.contact_imports (id, organization_id, request_id, created_by, total_rows, imported, duplicates,
                                      invalid, result)
  values (v_import_id, p_organization_id, p_request_id, v_uid, v_total, v_imported, v_duplicates, v_invalid, v_result);

  -- El trigger de la bitácora escribió una fila por contacto (sin valores, pero 1,000 filas para una sola acción).
  -- Se reemplazan por un resumen.
  delete from public.audit_logs a
  where a.id > v_audit_mark
    and a.organization_id = p_organization_id
    and a.table_name = 'contacts'
    and a.action = 'insert'
    and a.record_id = any (v_ids::text[]);
  insert into public.audit_logs (organization_id, actor_id, actor_label, action, table_name, record_id, changes)
  values (p_organization_id, v_uid, private.profile_label(v_uid), 'contacts_import', 'contacts', v_import_id::text,
          jsonb_build_object('total_rows', v_total, 'imported', v_imported, 'duplicates', v_duplicates,
                             'invalid', v_invalid));

  return v_result;
end;
$$;

comment on function public.import_contacts(uuid, jsonb, uuid, boolean) is
  'Importa hasta 1,000 contactos (Owner/Admin). p_dry_run = true solo revisa. Segura ante doble clic con '
  'p_request_id. Devuelve conteos y el estado de cada fila, sin datos personales. docs/DATABASE.md §4.7.';
revoke all on function public.import_contacts(uuid, jsonb, uuid, boolean) from public, anon;
grant execute on function public.import_contacts(uuid, jsonb, uuid, boolean) to authenticated;

-- ── 7. Agregar rápido (contacto + oportunidad, atómico) ─────────────────────
create function public.quick_add_lead(
  p_organization_id uuid,
  p_first_name text,
  p_phone text,
  p_title text,
  p_value numeric default null,
  p_last_name text default null,
  p_existing_contact_id uuid default null,
  p_request_id uuid default null
)
returns table (contact_id uuid, lead_id uuid, contact_created boolean)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_first text := nullif(trim(p_first_name), '');
  v_last text := nullif(trim(p_last_name), '');
  v_title text := trim(p_title);
  v_value numeric := coalesce(p_value, 0);
  v_phone text;
  v_contact uuid;
  v_lead uuid;
  v_created boolean := false;
  v_pipeline uuid;
  v_stage uuid;
  v_tz text;
  v_days integer;
  v_follow_up timestamptz;
begin
  if v_uid is null then
    raise exception 'Debes iniciar sesión.' using errcode = '42501';
  end if;
  if p_organization_id is null or not private.is_org_member(p_organization_id) then
    raise exception 'No tienes acceso a este negocio.' using errcode = '42501';
  end if;

  if p_request_id is not null then
    -- Dos envíos del mismo formulario se forman; el segundo devuelve lo que creó el primero.
    perform pg_advisory_xact_lock(
      hashtextextended('cierreflow.quick_add.' || p_organization_id || '.' || p_request_id, 0));
    select l.id, l.contact_id into v_lead, v_contact from public.leads l
    where l.organization_id = p_organization_id and l.request_id = p_request_id and l.created_by = v_uid;
    if v_lead is not null then
      return query
      select v_contact, v_lead,
             exists (select 1 from public.contacts c
                     where c.organization_id = p_organization_id and c.id = v_contact
                       and c.request_id = p_request_id);
      return;
    end if;
  end if;

  if v_title is null or char_length(v_title) not between 1 and 150 then
    raise exception 'Escribe qué le interesa (hasta 150 caracteres).' using errcode = '22023';
  end if;
  if v_value < 0 or v_value > 999999999999.99 then
    raise exception 'El valor estimado no es válido.' using errcode = '22023';
  end if;

  if p_existing_contact_id is not null then
    select c.id into v_contact from public.contacts c
    where c.organization_id = p_organization_id and c.id = p_existing_contact_id and c.deleted_at is null;
    if v_contact is null then
      raise exception 'El contacto elegido no existe o está en la papelera.';
    end if;
  else
    if v_first is null or char_length(v_first) > 100 then
      raise exception 'Escribe el nombre.' using errcode = '22023';
    end if;
    -- Igual que private.normalize_phone_text (aquí escrita completa: una función invoker no puede llamar a las
    -- funciones de private, que authenticated no ejecuta).
    v_phone := nullif(regexp_replace(trim(p_phone), '[\s().-]', '', 'g'), '');
    if v_phone ~ '^\+521[0-9]{10}$' then
      v_phone := '+52' || substr(v_phone, 5);
    end if;
    if v_phone is null or v_phone !~ '^\+[1-9][0-9]{7,14}$' then
      raise exception 'Escribe un teléfono válido, por ejemplo 55 1234 5678.' using errcode = '22023';
    end if;
    insert into public.contacts (organization_id, first_name, last_name, phone, owner_id, request_id)
    values (p_organization_id, v_first, v_last, v_phone, v_uid, p_request_id)
    returning id into v_contact;
    v_created := true;
  end if;

  select p.id into v_pipeline from public.pipelines p
  where p.organization_id = p_organization_id and p.is_default;
  select s.id into v_stage from public.pipeline_stages s
  where s.pipeline_id = v_pipeline and s.stage_type = 'open'
  order by s.position
  limit 1;
  if v_stage is null then
    raise exception 'Tu embudo no tiene etapas abiertas. Revisa Configuración → Embudo.';
  end if;

  select coalesce(st.timezone, 'America/Mexico_City'), coalesce(st.follow_up_default_days, 3)
    into v_tz, v_days
  from public.organization_settings st where st.organization_id = p_organization_id;
  v_tz := coalesce(v_tz, 'America/Mexico_City');
  v_days := coalesce(v_days, 3);
  v_follow_up := (date_trunc('day', now() at time zone v_tz) + make_interval(days => v_days) + interval '10 hours')
                 at time zone v_tz;

  insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, next_follow_up_at,
                            owner_id, request_id)
  values (p_organization_id, v_contact, v_pipeline, v_stage, v_title, v_value, v_follow_up, v_uid, p_request_id)
  returning id into v_lead;

  return query select v_contact, v_lead, v_created;
end;
$$;

comment on function public.quick_add_lead(uuid, text, text, text, numeric, text, uuid, uuid) is
  '"Agregar rápido": crea el contacto (o usa uno existente) y su oportunidad en la primera etapa del embudo, en una '
  'sola transacción. Security invoker: aplica la RLS de quien llama. docs/DATABASE.md §4.7.';
revoke all on function public.quick_add_lead(uuid, text, text, text, numeric, text, uuid, uuid) from public, anon;
grant execute on function public.quick_add_lead(uuid, text, text, text, numeric, text, uuid, uuid) to authenticated;

-- ── 8. create_organization con giro ─────────────────────────────────────────
-- Igual que en 20261118200000_idempotent_creates.sql, más p_sector: etapas y plantillas del giro.
drop function public.create_organization(text, uuid);

create function public.create_organization(p_name text, p_request_id uuid default null, p_sector text default 'general')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := trim(p_name);
  v_sector text := coalesce(nullif(trim(p_sector), ''), 'general');
  v_stages text[];
  v_org_id uuid;
  v_plan_id uuid;
  v_pipeline_id uuid;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Debes iniciar sesión.' using errcode = '42501';
  end if;
  if v_name is null or char_length(v_name) not between 2 and 120 then
    raise exception 'El nombre del negocio debe tener entre 2 y 120 caracteres.' using errcode = '22023';
  end if;
  select s.stages into v_stages from public.business_sectors s where s.code = v_sector;
  if v_stages is null then
    raise exception 'Elige un giro de la lista.' using errcode = '22023';
  end if;

  -- Evita que dos llamadas simultáneas rebasen el límite o creen el mismo negocio dos veces.
  perform pg_advisory_xact_lock(hashtextextended('cierreflow.create_organization.' || v_uid, 0));

  if p_request_id is not null then
    select id into v_org_id from public.organizations
    where created_by = v_uid and request_id = p_request_id;
    if v_org_id is not null then
      return v_org_id;
    end if;
  end if;

  if (select count(*) from public.organization_members where user_id = v_uid and role = 'owner') >= 2 then
    raise exception 'Ya eres propietario de 2 negocios, el máximo permitido.';
  end if;

  select id into v_plan_id from public.plans where code = 'free' and is_active;
  if v_plan_id is null then
    raise exception 'No hay un plan disponible. Intenta más tarde.';
  end if;

  insert into public.organizations (name, created_by, request_id, sector)
  values (v_name, v_uid, p_request_id, v_sector)
  returning id into v_org_id;
  insert into public.organization_subscriptions (organization_id, plan_id, status) values (v_org_id, v_plan_id, 'active');
  insert into public.organization_members (organization_id, user_id, role) values (v_org_id, v_uid, 'owner');
  insert into public.organization_settings (organization_id) values (v_org_id);

  insert into public.pipelines (organization_id, name, is_default, position, created_by)
  values (v_org_id, 'Embudo de ventas', true, 0, v_uid)
  returning id into v_pipeline_id;

  -- Etapas abiertas del giro, en orden, y al final Ganado y Perdido.
  v_count := cardinality(v_stages);
  insert into public.pipeline_stages (organization_id, pipeline_id, name, stage_type, position)
  select v_org_id, v_pipeline_id, s.name, 'open', (s.ord - 1)::integer
  from unnest(v_stages) with ordinality as s(name, ord);
  insert into public.pipeline_stages (organization_id, pipeline_id, name, stage_type, position)
  values (v_org_id, v_pipeline_id, 'Ganado', 'won', v_count),
         (v_org_id, v_pipeline_id, 'Perdido', 'lost', v_count + 1);

  insert into public.message_templates (organization_id, name, body, template_key, source_sector, sort_order,
                                        created_by)
  select v_org_id, t.name, t.body, t.template_key, t.sector_code, t.sort_order, v_uid
  from public.sector_message_templates t
  where t.sector_code = v_sector
  order by t.sort_order;

  return v_org_id;
end;
$$;

revoke all on function public.create_organization(text, uuid, text) from public, anon;
grant execute on function public.create_organization(text, uuid, text) to authenticated;

-- ── 9. Aplicar la plantilla del giro a un negocio existente ─────────────────
create function public.apply_sector_template(p_organization_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_sector text;
  v_targets text[];
  v_pipeline uuid;
  v_target text;
  v_stage record;
  v_kept_ids uuid[] := '{}'::uuid[];
  v_kept_names text[] := '{}'::text[];
  v_kept_keys text[] := '{}'::text[];
  v_removed_ids uuid[] := '{}'::uuid[];
  v_removed_names text[] := '{}'::text[];
  v_added_names text[] := '{}'::text[];
  v_blocked text;
  v_next_temp integer;
  v_open_count integer;
  v_templates integer;
  v_missing integer;
  v_room integer;
  v_clash text;
  v_sector_name text;
begin
  if v_uid is null or p_organization_id is null
     or not private.has_org_role(p_organization_id, array['owner', 'admin']) then
    raise exception 'No tienes permiso para editar este embudo.' using errcode = '42501';
  end if;

  select o.sector into v_sector from public.organizations o where o.id = p_organization_id;
  select s.stages, s.name into v_targets, v_sector_name from public.business_sectors s where s.code = v_sector;
  select p.id into v_pipeline from public.pipelines p
  where p.organization_id = p_organization_id and p.is_default
  for update;
  if v_pipeline is null or v_targets is null then
    raise exception 'Este negocio no tiene embudo.';
  end if;

  -- Se conserva la primera etapa abierta (por posición) cuyo nombre coincide con una del giro; las demás se quitan.
  for v_stage in
    select s.id, s.name, lower(trim(s.name)) as key from public.pipeline_stages s
    where s.pipeline_id = v_pipeline and s.stage_type = 'open'
    order by s.position, s.id
  loop
    if v_stage.key = any (select lower(trim(t)) from unnest(v_targets) as t)
       and not v_stage.key = any (v_kept_keys) then
      v_kept_ids := v_kept_ids || v_stage.id;
      v_kept_names := v_kept_names || v_stage.name;
      v_kept_keys := v_kept_keys || v_stage.key;
    else
      v_removed_ids := v_removed_ids || v_stage.id;
      v_removed_names := v_removed_names || v_stage.name;
    end if;
  end loop;

  -- Una etapa con oportunidades (también en la papelera) no se quita: no se cambia nada.
  select string_agg(format('%s (%s)', s.name, x.n), ', ' order by s.position)
    into v_blocked
  from public.pipeline_stages s
  join (select l.stage_id, count(*) as n from public.leads l
        where l.organization_id = p_organization_id and l.pipeline_id = v_pipeline
          and l.stage_id = any (v_removed_ids)
        group by l.stage_id) as x on x.stage_id = s.id;
  if v_blocked is not null then
    raise exception 'No se puede aplicar la plantilla: estas etapas tienen oportunidades: %. Muévelas a otra etapa primero.',
      v_blocked;
  end if;

  -- Ganado y Perdido no se tocan; si una se llama como una etapa del giro, el nombre chocaría (único por embudo).
  select string_agg(format('tu etapa de ventas %s se llama "%s"',
                           case s.stage_type when 'won' then 'ganadas' else 'perdidas' end, s.name),
                    ' y ' order by s.position)
    into v_clash
  from public.pipeline_stages s
  where s.pipeline_id = v_pipeline and s.stage_type in ('won', 'lost')
    and lower(trim(s.name)) = any (select lower(trim(t)) from unnest(v_targets) as t);
  if v_clash is not null then
    raise exception 'No se puede aplicar la plantilla: %, igual que una etapa de tu giro. Cámbiale el nombre y vuelve a intentarlo.',
      v_clash;
  end if;

  -- Nuevas etapas, con posiciones provisionales altas (posición única por embudo).
  select coalesce(max(s.position), 0) + 100 into v_next_temp from public.pipeline_stages s where s.pipeline_id = v_pipeline;
  foreach v_target in array v_targets loop
    if not lower(trim(v_target)) = any (v_kept_keys) then
      insert into public.pipeline_stages (organization_id, pipeline_id, name, stage_type, position)
      values (p_organization_id, v_pipeline, v_target, 'open', v_next_temp);
      v_next_temp := v_next_temp + 1;
      v_added_names := v_added_names || v_target;
      v_kept_keys := v_kept_keys || lower(trim(v_target));
    end if;
  end loop;

  if cardinality(v_removed_ids) > 0 then
    delete from public.pipeline_stages s where s.pipeline_id = v_pipeline and s.id = any (v_removed_ids);
  end if;

  -- Orden del giro: abiertas 0..n-1, Ganado n, Perdido n+1 (una sola sentencia: la posición única es diferible).
  v_open_count := cardinality(v_targets);
  update public.pipeline_stages s
  set position = x.new_position
  from (
    select st.id,
           case st.stage_type
             when 'won' then v_open_count
             when 'lost' then v_open_count + 1
             else (select (t.ord - 1)::integer
                   from unnest(v_targets) with ordinality as t(name, ord)
                   where lower(trim(t.name)) = lower(trim(st.name))
                   order by t.ord limit 1)
           end as new_position
    from public.pipeline_stages st
    where st.pipeline_id = v_pipeline
  ) as x
  where s.id = x.id and s.position is distinct from x.new_position;

  -- Mensajes del giro que el negocio todavía no tiene (por giro y clave). Si ya hay uno con el mismo nombre, el
  -- nuevo lleva el giro entre paréntesis: "Primer contacto (Barbería)". Nunca se borra ni se cambia uno existente.
  -- Solo entran los que caben en el máximo de 50 (el resto se informa en templates_skipped); así el trigger del
  -- límite nunca rechaza la operación completa.
  select count(*) into v_missing
  from public.sector_message_templates t
  where t.sector_code = v_sector
    and not exists (select 1 from public.message_templates m
                    where m.organization_id = p_organization_id and m.source_sector = v_sector
                      and m.template_key = t.template_key);
  v_room := greatest(50 - (select count(*) from public.message_templates m
                           where m.organization_id = p_organization_id), 0);

  insert into public.message_templates (organization_id, name, body, template_key, source_sector, sort_order)
  select p_organization_id, x.name, t.body, t.template_key, v_sector, t.sort_order
  from public.sector_message_templates t
  cross join lateral (
    select case
             when exists (select 1 from public.message_templates m
                          where m.organization_id = p_organization_id and lower(m.name) = lower(t.name))
             then left(t.name || ' (' || v_sector_name || ')', 60)
             else t.name
           end as name
  ) as x
  where t.sector_code = v_sector
    and not exists (select 1 from public.message_templates m
                    where m.organization_id = p_organization_id and m.source_sector = v_sector
                      and m.template_key = t.template_key)
    and not exists (select 1 from public.message_templates m
                    where m.organization_id = p_organization_id and lower(m.name) = lower(x.name))
  order by t.sort_order
  limit v_room
  on conflict do nothing;
  get diagnostics v_templates = row_count;

  return jsonb_build_object(
    'sector', v_sector,
    'added', to_jsonb(v_added_names),
    'removed', to_jsonb(v_removed_names),
    'kept', to_jsonb(v_kept_names),
    'templates_added', v_templates,
    'templates_skipped', v_missing - v_templates);
end;
$$;

comment on function public.apply_sector_template(uuid) is
  'Aplica el embudo y las plantillas del giro del negocio (organizations.sector). No quita etapas con '
  'oportunidades ni borra plantillas. Security invoker: Owner/Admin. docs/DATABASE.md §4.7.';
revoke all on function public.apply_sector_template(uuid) from public, anon;
grant execute on function public.apply_sector_template(uuid) to authenticated;
