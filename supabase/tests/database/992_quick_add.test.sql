-- Captura rápida de un cliente (mejoras del piloto, 20261119100000_pilot_capture_whatsapp_sectors.sql).
-- public.quick_add_lead crea, en una sola transacción, el contacto (nombre y teléfono) y su oportunidad en la
-- primera etapa abierta del embudo principal, con el próximo seguimiento a los días por defecto del negocio a las
-- 10:00 de su zona horaria. También puede usar un contacto que ya existe. Es security invoker: la RLS de contacts
-- y leads aplica a las dos inserciones. Con request_id, repetir el envío devuelve lo mismo y no duplica nada.
begin;
\ir _fixtures.psql

select plan(62);

\set sig 'public.quick_add_lead(uuid, text, text, text, numeric, text, uuid, uuid)'
\set rid1       '9a000000-0000-4000-8000-000000000001'
\set rid_atomic '9a000000-0000-4000-8000-000000000002'
\set rid_dup    '9a000000-0000-4000-8000-000000000003'
\set rid_exist  '9a000000-0000-4000-8000-000000000004'
\set rid_tz     '9a000000-0000-4000-8000-000000000005'

-- La llamada como texto, para throws_ok y results_eq (por nombre, como la hace PostgREST).
create function pg_temp.quick_add_sql(p_org uuid, p_first_name text, p_phone text, p_title text,
                                      p_value numeric default null, p_existing_contact_id uuid default null,
                                      p_request_id uuid default null)
returns text language sql as $$
  select format('select * from public.quick_add_lead(p_organization_id := %L, p_first_name := %L, p_phone := %L, '
                'p_title := %L, p_value := %L, p_existing_contact_id := %L, p_request_id := %L)',
                p_org, p_first_name, p_phone, p_title, p_value, p_existing_contact_id, p_request_id);
$$;

-- Otra persona usa un request_id ajeno: puede fallar con 23505 o crear lo suyo, pero nunca recibir lo ajeno.
create function pg_temp.quick_add_leak_check(p_org uuid, p_phone text, p_request_id uuid,
                                             p_other_contact uuid, p_other_lead uuid)
returns text language plpgsql as $$
declare
  v_contact uuid;
  v_lead uuid;
begin
  select q.contact_id, q.lead_id into v_contact, v_lead
  from public.quick_add_lead(p_organization_id := p_org, p_first_name := 'Otra persona', p_phone := p_phone,
                             p_title := 'Mismo request_id', p_request_id := p_request_id) q;
  if not found then
    return 'no devolvió ninguna fila';
  end if;
  if v_contact = p_other_contact or v_lead = p_other_lead then
    return 'devolvió el registro de otra persona';
  end if;
  return 'sin datos ajenos';
exception
  when unique_violation then
    return 'sin datos ajenos';
  when others then
    return 'error ' || sqlstate || ': ' || sqlerrm;
end $$;

grant execute on function pg_temp.quick_add_sql(uuid, text, text, text, numeric, uuid, uuid) to anon, authenticated;
grant execute on function pg_temp.quick_add_leak_check(uuid, text, uuid, uuid, uuid) to authenticated;

-- ── 1. Estructura ───────────────────────────────────────────────────────────
select has_function('public', 'quick_add_lead',
  array['uuid', 'text', 'text', 'text', 'numeric', 'text', 'uuid', 'uuid'],
  '1.1 existe quick_add_lead(negocio, nombre, teléfono, servicio, valor, apellido, contacto existente, request_id)');
select is(pg_get_function_result(to_regprocedure(:'sig')),
  'TABLE(contact_id uuid, lead_id uuid, contact_created boolean)',
  '1.2 devuelve una fila con contact_id, lead_id y contact_created');
select is((select proargnames::text[] from pg_proc where oid = to_regprocedure(:'sig')),
  array['p_organization_id', 'p_first_name', 'p_phone', 'p_title', 'p_value', 'p_last_name',
        'p_existing_contact_id', 'p_request_id', 'contact_id', 'lead_id', 'contact_created'],
  '1.3 los parámetros se llaman como los manda la interfaz (PostgREST llama por nombre)');
select is((select pronargdefaults::int from pg_proc where oid = to_regprocedure(:'sig')), 4,
  '1.4 valor, apellido, contacto existente y request_id son opcionales');
select ok((select not prosecdef and 'search_path=""' = any(coalesce(proconfig, '{}'))
           from pg_proc where oid = to_regprocedure(:'sig')),
  '1.5 es security invoker (la RLS aplica a las dos inserciones) y fija search_path vacío');
select ok(has_function_privilege('authenticated', :'sig', 'execute')
          and not has_function_privilege('anon', :'sig', 'execute'),
  '1.6 la ejecuta authenticated; anon no');

-- ── 2. Quién la puede usar ──────────────────────────────────────────────────
select count(*)::int as contacts_a0 from public.contacts where organization_id = :'org_a' \gset
select count(*)::int as leads_a0 from public.leads where organization_id = :'org_a' \gset

select pg_temp.login_anon();
select throws_ok(pg_temp.quick_add_sql(:'org_a', 'Anónimo', '+52 55 1000 0001', 'Sonda'), '42501', null,
  '2.1 anon no la ejecuta');
select pg_temp.login_as(null);
select throws_ok(pg_temp.quick_add_sql(:'org_a', 'Sin sesión', '+52 55 1000 0002', 'Sonda'), '42501',
  'Debes iniciar sesión.', '2.2 sin usuario en la sesión: "Debes iniciar sesión."');
select pg_temp.login_as(:'outsider');
select throws_ok(pg_temp.quick_add_sql(:'org_a', 'Intruso', '+52 55 1000 0003', 'Sonda'), '42501',
  'No tienes acceso a este negocio.', '2.3 alguien sin negocio no crea nada en la Org A');
select pg_temp.login_as(:'owner_b');
select throws_ok(pg_temp.quick_add_sql(:'org_a', 'Intruso', '+52 55 1000 0004', 'Sonda'), '42501',
  'No tienes acceso a este negocio.', '2.4 el owner de otro negocio tampoco');
select throws_ok(pg_temp.quick_add_sql(gen_random_uuid(), 'Intruso', '+52 55 1000 0005', 'Sonda'), '42501',
  'No tienes acceso a este negocio.', '2.5 un negocio inventado da el mismo error (no revela qué negocios existen)');
select throws_ok(pg_temp.quick_add_sql(:'org_a', '', null, ''), '42501',
  'No tienes acceso a este negocio.', '2.6 con datos inválidos, primero se revisa el acceso (la validación no da pistas)');
select pg_temp.logout();
select is((select count(*)::int from public.contacts where organization_id = :'org_a')
          + (select count(*)::int from public.leads where organization_id = :'org_a'),
  :contacts_a0 + :leads_a0, '2.7 ningún intento rechazado dejó contactos ni oportunidades en la Org A');

-- ── 3. Captura de un cliente nuevo (member_a) ───────────────────────────────
select pg_temp.login_as(:'member_a');
select contact_id as qa_contact, lead_id as qa_lead, contact_created as qa_created
from public.quick_add_lead(p_organization_id := :'org_a', p_first_name := 'Lucía', p_phone := '+52 55 1234-5678',
                           p_title := 'Afinación mayor', p_value := 1500.50, p_last_name := 'Rápida',
                           p_request_id := :'rid1') \gset
select pg_temp.logout();

select is(:'qa_created'::boolean, true,
  '3.1 un member (el rol más bajo) la usa y se crea el contacto (contact_created = true)');
select is((select count(*)::int from public.contacts where organization_id = :'org_a'), :contacts_a0 + 1,
  '3.2 se crea exactamente un contacto');
select results_eq(
  format($$select organization_id, first_name, last_name, phone, owner_id, created_by, request_id, deleted_at
           from public.contacts where id = %L$$, :'qa_contact'),
  format($$values (%L::uuid, 'Lucía'::text, 'Rápida'::text, '+525512345678'::text, %L::uuid, %L::uuid, %L::uuid,
                   null::timestamptz)$$, :'org_a', :'member_a', :'member_a', :'rid1'),
  '3.3 el contacto: nombre, apellido, teléfono en E.164 (sin espacios ni guiones), responsable quien captura y request_id');
select is((select count(*)::int from public.leads where organization_id = :'org_a'), :leads_a0 + 1,
  '3.4 se crea exactamente una oportunidad');
select results_eq(
  format($$select organization_id, contact_id, pipeline_id, stage_id, title, value::numeric, status, owner_id,
                  created_by, request_id, deleted_at
           from public.leads where id = %L$$, :'qa_lead'),
  format($$values (%L::uuid, %L::uuid, %L::uuid, %L::uuid, 'Afinación mayor'::text, 1500.50::numeric, 'open'::text,
                   %L::uuid, %L::uuid, %L::uuid, null::timestamptz)$$,
         :'org_a', :'qa_contact', :'pipeline_a', :'stage_a_new', :'member_a', :'member_a', :'rid1'),
  '3.5 la oportunidad: del contacto nuevo, en la primera etapa del embudo principal, abierta, con valor y responsable');
select is((select next_follow_up_at from public.leads where id = :'qa_lead'),
  (((now() at time zone 'America/Mexico_City')::date + 3) + time '10:00') at time zone 'America/Mexico_City',
  '3.6 próximo seguimiento: hoy + 3 días (lo predeterminado) a las 10:00 de la Ciudad de México');
select ok(
  (select count(*) from public.usage_events where organization_id = :'org_a' and event_type = 'contact.created'
     and metadata ->> 'record_id' = :'qa_contact' and actor_id = :'member_a') = 1
  and (select count(*) from public.usage_events where organization_id = :'org_a' and event_type = 'lead.created'
     and metadata ->> 'record_id' = :'qa_lead' and actor_id = :'member_a') = 1,
  '3.7 registra un evento de uso contact.created y uno lead.created, de member_a');
select ok(
  (select count(*) from public.audit_logs where organization_id = :'org_a' and table_name = 'contacts'
     and action = 'insert' and record_id = :'qa_contact' and actor_id = :'member_a') = 1
  and (select count(*) from public.audit_logs where organization_id = :'org_a' and table_name = 'leads'
     and action = 'insert' and record_id = :'qa_lead' and actor_id = :'member_a') = 1,
  '3.8 la bitácora registra la creación del contacto y de la oportunidad, hechas por member_a');
select is((select count(*)::int from public.audit_logs
           where record_id in (:'qa_contact', :'qa_lead')
             and (changes::text ~ '5512345678' or changes::text ~ 'Lucía' or changes ? 'request_id')),
  0, '3.9 la bitácora no guarda el teléfono, el nombre ni el request_id');

-- ── 4. Todo o nada ──────────────────────────────────────────────────────────
-- La Org A se deja justo en su límite de oportunidades activas: el contacto entra, la oportunidad no.
select count(*)::int as active_a from public.leads
where organization_id = :'org_a' and deleted_at is null and status = 'open' \gset
select count(*)::int as contacts_a4 from public.contacts where organization_id = :'org_a' \gset
select count(*)::int as leads_a4 from public.leads where organization_id = :'org_a' \gset
update public.plans set max_active_leads = :active_a where code = 'free';

select pg_temp.login_as(:'member_a');
select throws_ok(
  pg_temp.quick_add_sql(:'org_a', 'Sin lugar', '+52 81 5555 0000', 'Servicio sin lugar', null, null, :'rid_atomic'),
  'P0001',
  format('Tu plan permite hasta %s %s. Cierra (como ganada o perdida) o elimina alguna para agregar otra.',
         :active_a, case when :active_a = 1 then 'oportunidad activa' else 'oportunidades activas' end),
  '4.1 con el plan lleno, la oportunidad no se crea y el aviso del plan llega tal cual');
select pg_temp.logout();
select is((select count(*)::int from public.contacts where organization_id = :'org_a'), :contacts_a4,
  '4.2 el contacto tampoco quedó guardado (todo o nada)');
select is(array[(select count(*)::int from public.leads where organization_id = :'org_a'),
                (select count(*)::int from public.contacts where phone = '+528155550000' or request_id = :'rid_atomic')],
  array[:leads_a4, 0], '4.3 ni oportunidad, ni contacto con ese teléfono o ese request_id');

update public.plans set max_active_leads = 200 where code = 'free';
select pg_temp.login_as(:'member_a');
select contact_created as atomic_created
from public.quick_add_lead(p_organization_id := :'org_a', p_first_name := 'Sin lugar', p_phone := '+52 81 5555 0000',
                           p_title := 'Servicio sin lugar', p_request_id := :'rid_atomic') \gset
select pg_temp.logout();
select ok(:'atomic_created'::boolean
          and (select count(*) from public.contacts where organization_id = :'org_a' and request_id = :'rid_atomic') = 1
          and (select count(*) from public.leads where organization_id = :'org_a' and request_id = :'rid_atomic') = 1,
  '4.4 con lugar en el plan, el mismo envío (mismo request_id) funciona: un contacto y una oportunidad');

-- ── 5. Validación ───────────────────────────────────────────────────────────
select count(*)::int as contacts_a5 from public.contacts where organization_id = :'org_a' \gset
select count(*)::int as leads_a5 from public.leads where organization_id = :'org_a' \gset

select pg_temp.login_as(:'member_a');
select throws_ok(pg_temp.quick_add_sql(:'org_a', 'Válido', '+52 55 2000 0001', '   '), '22023',
  'Escribe qué le interesa (hasta 150 caracteres).', '5.1 el servicio de interés con solo espacios se rechaza');
select throws_ok(pg_temp.quick_add_sql(:'org_a', 'Válido', '+52 55 2000 0001', null), '22023',
  'Escribe qué le interesa (hasta 150 caracteres).', '5.2 sin servicio de interés, igual');
select throws_ok(pg_temp.quick_add_sql(:'org_a', 'Válido', '+52 55 2000 0001', repeat('x', 151)), '22023',
  'Escribe qué le interesa (hasta 150 caracteres).', '5.3 el servicio de interés tiene máximo 150 caracteres');
select throws_ok(pg_temp.quick_add_sql(:'org_a', 'Válido', '+52 55 2000 0001', 'Servicio', -1), '22023',
  'El valor estimado no es válido.', '5.4 un valor negativo se rechaza');
select throws_ok(pg_temp.quick_add_sql(:'org_a', 'Válido', '+52 55 2000 0001', 'Servicio', 1000000000000), '22023',
  'El valor estimado no es válido.', '5.5 un valor mayor a 999,999,999,999.99 se rechaza');
select throws_ok(pg_temp.quick_add_sql(:'org_a', '', '+52 55 2000 0001', 'Servicio'), '22023',
  'Escribe el nombre.', '5.6 el nombre vacío se rechaza');
select throws_ok(pg_temp.quick_add_sql(:'org_a', repeat('n', 101), '+52 55 2000 0001', 'Servicio'), '22023',
  'Escribe el nombre.', '5.7 el nombre tiene máximo 100 caracteres');
select throws_ok(pg_temp.quick_add_sql(:'org_a', 'Válido', '123', 'Servicio'), '22023',
  'Escribe un teléfono válido, por ejemplo 55 1234 5678.', '5.8 un teléfono inválido se rechaza');
select throws_ok(pg_temp.quick_add_sql(:'org_a', 'Válido', null, 'Servicio'), '22023',
  'Escribe un teléfono válido, por ejemplo 55 1234 5678.', '5.9 el teléfono es obligatorio para un contacto nuevo');
select pg_temp.logout();
select is(array[(select count(*)::int from public.contacts where organization_id = :'org_a'),
                (select count(*)::int from public.leads where organization_id = :'org_a')],
  array[:contacts_a5, :leads_a5], '5.10 ninguna llamada rechazada creó contactos ni oportunidades');

-- ── 6. Teléfono repetido ────────────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select throws_ok(
  pg_temp.quick_add_sql(:'org_a', 'Lucía otra vez', '+52 (55) 1234.5678', 'Otro servicio', null, null, :'rid_dup'),
  '23505', 'duplicate key value violates unique constraint "contacts_org_phone_unique"',
  '6.1 el mismo teléfono (con paréntesis y puntos) choca con el contacto que ya existe y el error llega tal cual');
select pg_temp.logout();
select is(array[(select count(*)::int from public.contacts where organization_id = :'org_a'),
                (select count(*)::int from public.leads where organization_id = :'org_a'),
                (select count(*)::int from public.contacts where request_id = :'rid_dup')
                + (select count(*)::int from public.leads where request_id = :'rid_dup')],
  array[:contacts_a5, :leads_a5, 0], '6.2 no se creó ni el contacto ni la oportunidad');

-- ── 7. Con un contacto que ya existe ────────────────────────────────────────
insert into public.contacts (organization_id, first_name, phone)
values (:'org_a', 'Contacto Existente', '+525511112222') returning id as c_exist \gset
insert into public.contacts (organization_id, first_name, phone, deleted_at)
values (:'org_a', 'Contacto en Papelera', '+525533334444', now()) returning id as c_trash \gset
insert into public.contacts (organization_id, first_name, phone)
values (:'org_b', 'Contacto de B', '+525577778888') returning id as c_b \gset
select count(*)::int as contacts_a7 from public.contacts where organization_id = :'org_a' \gset

-- Sin valor (null → 0) y sin nombre ni teléfono: no se crea contacto, así que no se validan.
select pg_temp.login_as(:'member_a');
select contact_id as ex_contact, lead_id as ex_lead, contact_created as ex_created
from public.quick_add_lead(p_organization_id := :'org_a', p_first_name := null, p_phone := null,
                           p_title := 'Revisión de frenos', p_existing_contact_id := :'c_exist',
                           p_request_id := :'rid_exist') \gset
select pg_temp.logout();

select is(:'ex_contact'::uuid, :'c_exist'::uuid, '7.1 devuelve el contacto elegido');
select is(:'ex_created'::boolean, false, '7.2 contact_created = false');
select is((select count(*)::int from public.contacts where organization_id = :'org_a'), :contacts_a7,
  '7.3 no crea otro contacto');
select results_eq(
  format($$select organization_id, contact_id, stage_id, title, value::numeric, status, owner_id, request_id
           from public.leads where id = %L$$, :'ex_lead'),
  format($$values (%L::uuid, %L::uuid, %L::uuid, 'Revisión de frenos'::text, 0::numeric, 'open'::text, %L::uuid,
                   %L::uuid)$$, :'org_a', :'c_exist', :'stage_a_new', :'member_a', :'rid_exist'),
  '7.4 la oportunidad es de ese contacto, con valor 0 si no se escribe y con el request_id');

select pg_temp.login_as(:'member_a');
select throws_ok(pg_temp.quick_add_sql(:'org_a', null, null, 'Servicio', null, :'c_trash'), 'P0001',
  'El contacto elegido no existe o está en la papelera.', '7.5 un contacto en la papelera no se puede elegir');
select pg_temp.login_as(:'admin_a');
select throws_ok(pg_temp.quick_add_sql(:'org_a', null, null, 'Servicio', null, :'c_trash'), 'P0001',
  'El contacto elegido no existe o está en la papelera.',
  '7.6 tampoco por un admin, que sí ve la papelera (debe ser un contacto activo)');
select pg_temp.login_as(:'member_a');
select throws_ok(pg_temp.quick_add_sql(:'org_a', null, null, 'Servicio', null, :'c_b'), 'P0001',
  'El contacto elegido no existe o está en la papelera.', '7.7 un contacto de la Org B no se puede usar en la Org A');
select pg_temp.logout();
select is(array[(select count(*)::int from public.leads where contact_id in (:'c_trash', :'c_b')),
                (select count(*)::int from public.contacts where organization_id = :'org_a')],
  array[0, :contacts_a7], '7.8 ninguno de esos intentos creó oportunidades ni contactos');

-- ── 8. Envíos repetidos (request_id) ────────────────────────────────────────
select count(*)::int as contacts_a8 from public.contacts where organization_id = :'org_a' \gset
select count(*)::int as leads_a8 from public.leads where organization_id = :'org_a' \gset

-- Doble clic: la misma petición de la sección 3.
select pg_temp.login_as(:'member_a');
select contact_id as r_contact, lead_id as r_lead, contact_created as r_created
from public.quick_add_lead(p_organization_id := :'org_a', p_first_name := 'Lucía', p_phone := '+52 55 1234-5678',
                           p_title := 'Afinación mayor', p_value := 1500.50, p_last_name := 'Rápida',
                           p_request_id := :'rid1') \gset
select pg_temp.logout();

select is(:'r_lead'::uuid, :'qa_lead'::uuid, '8.1 el mismo request_id devuelve la misma oportunidad');
select is(:'r_contact'::uuid, :'qa_contact'::uuid, '8.2 y el mismo contacto');
select is(:'r_created'::boolean, true,
  '8.3 contact_created sigue en true (el contacto se creó con ese request_id)');
select is(array[(select count(*)::int from public.contacts where organization_id = :'org_a'),
                (select count(*)::int from public.leads where organization_id = :'org_a'),
                (select count(*)::int from public.contacts where organization_id = :'org_a' and request_id = :'rid1'),
                (select count(*)::int from public.leads where organization_id = :'org_a' and request_id = :'rid1')],
  array[:contacts_a8, :leads_a8, 1, 1], '8.4 no se duplicó nada: un contacto y una oportunidad con ese request_id');

select pg_temp.login_as(:'member_a');
select results_eq(pg_temp.quick_add_sql(:'org_a', null, null, 'Revisión de frenos', null, :'c_exist', :'rid_exist'),
  format($$values (%L::uuid, %L::uuid, false)$$, :'c_exist', :'ex_lead'),
  '8.5 repetir la de un contacto existente devuelve lo mismo, con contact_created = false');

-- Otra persona del mismo negocio con el mismo request_id no recibe lo de member_a.
select pg_temp.login_as(:'admin_a');
select is(pg_temp.quick_add_leak_check(:'org_a', '+52 55 4444 3333', :'rid1', :'qa_contact', :'qa_lead'),
  'sin datos ajenos', '8.6 admin_a con el request_id de member_a: falla con 23505 o crea lo suyo, nunca recibe lo ajeno');
select pg_temp.logout();
select is(array[(select count(*)::int from public.leads where organization_id = :'org_a' and request_id = :'rid1'
                   and created_by = :'member_a'),
                (select count(*)::int from public.leads where organization_id = :'org_a' and request_id = :'rid1'),
                (select count(*)::int from public.contacts where organization_id = :'org_a' and phone = '+525544443333')],
  array[1, 1, 0], '8.7 el intento de admin_a no dejó nada: sigue solo la oportunidad de member_a');

-- ── 9. Primera etapa abierta y zona horaria del negocio ─────────────────────
-- Etapas de la Org A reordenadas: Ganado 0, Perdido 1, la segunda abierta 2, Nuevo 3, las otras abiertas 4 y 5.
-- La Org A pasa a Tijuana con 7 días para el seguimiento.
select id as stage_a_second from public.pipeline_stages where pipeline_id = :'pipeline_a' and position = 1 \gset
update public.pipeline_stages
set position = case id when :'stage_a_won' then 0 when :'stage_a_lost' then 1 when :'stage_a_second' then 2
                       when :'stage_a_new' then 3 else position + 2 end
where pipeline_id = :'pipeline_a';
update public.organization_settings set timezone = 'America/Tijuana', follow_up_default_days = 7
where organization_id = :'org_a';

select pg_temp.login_as(:'member_a');
select contact_id as tz_contact, lead_id as tz_lead
from public.quick_add_lead(p_organization_id := :'org_a', p_first_name := 'Martín', p_phone := '+52 1 55 9876 5432',
                           p_title := 'Cambio de aceite', p_request_id := :'rid_tz') \gset
select pg_temp.logout();

select is((select phone from public.contacts where id = :'tz_contact'), '+525598765432',
  '9.1 un celular escrito con el 1 de antes (+52 1 …) se guarda sin él');
select is((select stage_id from public.leads where id = :'tz_lead'), :'stage_a_second'::uuid,
  '9.2 la oportunidad entra en la etapa abierta de menor posición (no en Ganado ni en Nuevo)');
select is((select next_follow_up_at from public.leads where id = :'tz_lead'),
  (((now() at time zone 'America/Tijuana')::date + 7) + time '10:00') at time zone 'America/Tijuana',
  '9.3 próximo seguimiento: hoy + los días del negocio (7) a las 10:00 de su zona (Tijuana)');

-- ── 10. Aislamiento entre negocios ──────────────────────────────────────────
-- owner_b captura en la Org B con el mismo teléfono y el mismo request_id que member_a en la Org A.
select pg_temp.login_as(:'owner_b');
select contact_id as b_contact, lead_id as b_lead, contact_created as b_created
from public.quick_add_lead(p_organization_id := :'org_b', p_first_name := 'Lucía', p_phone := '+52 55 1234-5678',
                           p_title := 'Afinación mayor', p_request_id := :'rid1') \gset
select pg_temp.logout();

select ok(:'b_created'::boolean and :'b_contact'::uuid <> :'qa_contact'::uuid and :'b_lead'::uuid <> :'qa_lead'::uuid,
  '10.1 mismo teléfono y request_id en otro negocio: crea su propio contacto y su oportunidad');
select results_eq(
  format($$select l.organization_id, l.contact_id, l.pipeline_id, l.stage_id, l.owner_id, c.organization_id, c.phone,
                  l.next_follow_up_at
           from public.leads l join public.contacts c on c.id = l.contact_id where l.id = %L$$, :'b_lead'),
  format($$values (%L::uuid, %L::uuid, %L::uuid, %L::uuid, %L::uuid, %L::uuid, '+525512345678'::text,
                   (((now() at time zone 'America/Mexico_City')::date + 3) + time '10:00')
                     at time zone 'America/Mexico_City')$$,
         :'org_b', :'b_contact', :'pipeline_b', :'stage_b_new', :'owner_b', :'org_b'),
  '10.2 todo queda en la Org B, con su embudo y su configuración (Ciudad de México, 3 días), no los de la Org A');

select pg_temp.login_as(:'owner_b');
select throws_ok(pg_temp.quick_add_sql(:'org_a', 'Lucía', '+52 55 1234-5678', 'Afinación mayor', null, null, :'rid1'),
  '42501', 'No tienes acceso a este negocio.', '10.3 owner_b con el request_id de member_a no obtiene nada de la Org A');
select pg_temp.login_as(:'member_a');
select throws_ok(pg_temp.quick_add_sql(:'org_b', 'Lucía', '+52 55 1234-5678', 'Afinación mayor', null, null, :'rid1'),
  '42501', 'No tienes acceso a este negocio.', '10.4 member_a no obtiene nada de la Org B con el mismo request_id');
select results_eq(
  pg_temp.quick_add_sql(:'org_a', 'Lucía', '+52 55 1234-5678', 'Afinación mayor', 1500.50, null, :'rid1'),
  format($$values (%L::uuid, %L::uuid, true)$$, :'qa_contact', :'qa_lead'),
  '10.5 member_a repite su envío y recibe lo suyo, nunca los ids de la Org B');
select pg_temp.login_as(:'owner_b');
select results_eq(
  pg_temp.quick_add_sql(:'org_b', 'Lucía', '+52 55 1234-5678', 'Afinación mayor', null, null, :'rid1'),
  format($$values (%L::uuid, %L::uuid, true)$$, :'b_contact', :'b_lead'),
  '10.6 y owner_b, lo de la Org B');
select pg_temp.logout();

select * from finish();
rollback;
