-- Términos y condiciones, Plan Fundador y exportación de datos (2026-11-19).
-- Diseño: docs/DATABASE.md §3.22–3.24 y §4.8; seguridad: docs/SECURITY.md §3 y §4. Pruebas pgTAP 994, 995 y 996.
--
-- 1. Términos y condiciones: catálogo de versiones y aceptaciones (usuario, versión, fecha). Cada quien ve solo lo
--    suyo y nadie las edita ni las borra; se van solo con la cuenta.
-- 2. Plan Fundador: mismo catálogo `plans` con puesta en marcha y precio fijo por N meses; la suscripción gana
--    "pagado hasta" y el día en que empezó el plan. Solo el administrador la cambia (funciones private.admin_*).
-- 3. Exportar datos: funciones por lotes para Owner/Admin y una entrada en la bitácora con solo conteos.

-- ── Bitácora: acciones nuevas ───────────────────────────────────────────────
alter table public.audit_logs drop constraint audit_logs_action_check;
alter table public.audit_logs add constraint audit_logs_action_check check (action in (
  'insert', 'update', 'delete', 'soft_delete', 'restore', 'role_change', 'ownership_transfer', 'member_join',
  'member_leave', 'member_remove', 'invitation_create', 'invitation_revoke', 'invitation_accept', 'contacts_import',
  'plan_assign', 'plan_renew', 'plan_cancel', 'data_export'));

-- ════════════════════════════════════════════════════════════════════════════
-- 1. TÉRMINOS Y CONDICIONES
-- ════════════════════════════════════════════════════════════════════════════

-- Versiones publicadas. La vigente es la más reciente (el texto vive en la app: src/features/legal/terms-content.tsx,
-- con la misma versión en TERMS_VERSION). Cambiar los términos = una migración que inserta la versión nueva + el
-- texto nuevo en la app, desplegados juntos (docs/OPERACION-PILOTO.md).
create table public.terms_versions (
  version text primary key check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  summary text not null check (char_length(summary) between 1 and 500),
  published_at timestamptz not null default now()
);

comment on table public.terms_versions is
  'Versiones de los Términos y condiciones. La vigente es max(version). Solo cambia con migraciones.';
comment on column public.terms_versions.summary is 'Qué cambió (se muestra al pedir aceptar una versión nueva).';

alter table public.terms_versions enable row level security;

create policy terms_versions_select on public.terms_versions
  for select to authenticated
  using (true);

grant select on public.terms_versions to authenticated;
grant select on public.terms_versions to service_role;

insert into public.terms_versions (version, summary)
values ('2026-11-19', 'Primera versión de los Términos y condiciones de CierreFlow.');

-- Aceptaciones: quién, qué versión y cuándo. Sin organization_id: es de la persona, no de un negocio. La del Owner
-- cuenta como la del negocio (private.organization_terms_status).
create table public.terms_acceptances (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  terms_version text not null references public.terms_versions (version) on delete restrict,
  accepted_at timestamptz not null default now(),
  constraint terms_acceptances_user_version_key unique (user_id, terms_version)
);

create index terms_acceptances_terms_version_idx on public.terms_acceptances (terms_version);

comment on table public.terms_acceptances is
  'Aceptación de los Términos y condiciones: usuario, versión y fecha. Nadie la edita ni la borra; se borra solo '
  'en cascada con la cuenta (cancelación ARCO).';

alter table public.terms_acceptances enable row level security;

create policy terms_acceptances_select on public.terms_acceptances
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Solo la versión vigente y solo a nombre propio. El usuario y la fecha los pone la base (privilegio de INSERT solo
-- sobre terms_version).
create policy terms_acceptances_insert on public.terms_acceptances
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and terms_version = (select max(v.version) from public.terms_versions v)
  );

grant select on public.terms_acceptances to authenticated;
grant insert (terms_version) on public.terms_acceptances to authenticated;
grant select on public.terms_acceptances to service_role;

-- Ni el administrador las edita o borra directamente. Solo se borran en cascada al borrar la cuenta (auth.users →
-- profiles → terms_acceptances): ese borrado lo ejecuta el trigger de la llave foránea, así que la profundidad de
-- triggers es mayor que 1.
create function private.protect_terms_acceptances()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'Las aceptaciones de los términos no se pueden cambiar ni borrar.' using errcode = '42501';
end;
$$;

revoke all on function private.protect_terms_acceptances() from public, anon, authenticated;

create trigger protect_terms_acceptances before update or delete on public.terms_acceptances
  for each row execute function private.protect_terms_acceptances();

-- Estado de quien llama: versión vigente, qué cambió, si ya la aceptó y si había aceptado alguna anterior.
create function public.get_terms_status()
returns table (current_version text, summary text, accepted_at timestamptz, previously_accepted boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select v.version,
         v.summary,
         (select a.accepted_at from public.terms_acceptances a
          where a.user_id = (select auth.uid()) and a.terms_version = v.version),
         exists (select 1 from public.terms_acceptances a
                 where a.user_id = (select auth.uid()) and a.terms_version <> v.version)
  from public.terms_versions v
  order by v.version desc
  limit 1;
$$;

comment on function public.get_terms_status() is
  'Términos y condiciones de quien llama: versión vigente, resumen, fecha de aceptación (null si falta) y si '
  'aceptó una versión anterior.';
revoke all on function public.get_terms_status() from public, anon;
grant execute on function public.get_terms_status() to authenticated;

-- Aceptar la versión vigente. p_version es la que la persona leyó: si ya no es la vigente, no se acepta.
create function public.accept_terms(p_version text)
returns timestamptz
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_current text;
  v_accepted_at timestamptz;
begin
  if v_uid is null then
    raise exception 'Inicia sesión para aceptar los términos.' using errcode = '42501';
  end if;
  select max(v.version) into v_current from public.terms_versions v;
  if p_version is distinct from v_current then
    raise exception 'Los términos se actualizaron. Vuelve a cargar la página para leer la versión vigente.'
      using errcode = '22023';
  end if;

  insert into public.terms_acceptances (terms_version) values (p_version)
  on conflict (user_id, terms_version) do nothing;

  select a.accepted_at into v_accepted_at
  from public.terms_acceptances a
  where a.user_id = v_uid and a.terms_version = p_version;
  return v_accepted_at;
end;
$$;

comment on function public.accept_terms(text) is
  'Registra que quien llama acepta la versión vigente de los Términos y condiciones. Repetirla no duplica.';
revoke all on function public.accept_terms(text) from public, anon;
grant execute on function public.accept_terms(text) to authenticated;

-- La aceptación del negocio = la de su Owner (solo el administrador la consulta; la usa admin_set_plan).
create function private.organization_terms_status(p_organization_id uuid)
returns table (owner_email text, current_version text, accepted_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.email, v.version, a.accepted_at
  from public.organization_members m
  join public.profiles p on p.id = m.user_id
  cross join (select max(t.version) as version from public.terms_versions t) v
  left join public.terms_acceptances a on a.user_id = m.user_id and a.terms_version = v.version
  where m.organization_id = p_organization_id and m.role = 'owner';
$$;

revoke all on function private.organization_terms_status(uuid) from public, anon, authenticated, service_role;

-- ════════════════════════════════════════════════════════════════════════════
-- 2. PLAN FUNDADOR Y SUSCRIPCIÓN MANUAL
-- ════════════════════════════════════════════════════════════════════════════

alter table public.plans
  add column setup_fee numeric(14, 2) not null default 0 check (setup_fee >= 0),
  add column price_lock_months smallint check (price_lock_months between 1 and 120),
  add column price_monthly_after_lock numeric(14, 2) check (price_monthly_after_lock >= 0),
  add constraint plans_price_lock_check check ((price_lock_months is null) = (price_monthly_after_lock is null));

comment on column public.plans.price_monthly is
  'MXN al mes, sin IVA: el IVA se agrega al facturar (decisión del usuario, 2026-11-19).';
comment on column public.plans.setup_fee is 'Puesta en marcha: pago único en MXN, sin IVA. 0 = no tiene.';
comment on column public.plans.price_lock_months is
  'Meses de precio fijo desde organization_subscriptions.plan_started_on. null = sin precio fijo.';
comment on column public.plans.price_monthly_after_lock is 'Mensualidad (MXN, sin IVA) al terminar el precio fijo.';

-- Mismos límites que el plan gratuito: subirlos exige antes reescribir la RLS (ROADMAP.md, "Pendientes").
insert into public.plans (code, name, description, price_monthly, setup_fee, price_lock_months,
                          price_monthly_after_lock, max_members, max_contacts, max_active_leads, max_pipelines,
                          sort_order)
select 'fundador', 'Fundador', 'Para los primeros negocios que usan CierreFlow.', 699, 990, 12, 799,
       f.max_members, f.max_contacts, f.max_active_leads, f.max_pipelines, 10
from public.plans f
where f.code = 'free';

alter table public.organization_subscriptions
  add column paid_until date,
  add column plan_started_on date;

-- Relleno de los negocios que ya existen. El trigger de la bitácora registraría un "Cambió el plan" en cada negocio
-- (sin autor), y su plan no cambió: se quitan esas entradas, como hacen las funciones del administrador.
do $$
declare
  v_audit_mark bigint := coalesce((select max(a.id) from public.audit_logs a), 0);
begin
  update public.organization_subscriptions s
  set plan_started_on = (s.created_at at time zone 'America/Mexico_City')::date;
  delete from public.audit_logs a
  where a.id > v_audit_mark and a.table_name = 'organization_subscriptions' and a.action = 'update';
end;
$$;

alter table public.organization_subscriptions
  alter column plan_started_on set default ((now() at time zone 'America/Mexico_City')::date),
  alter column plan_started_on set not null;

comment on column public.organization_subscriptions.paid_until is
  'Último día cubierto por el pago (incluido), en la zona horaria del negocio. null = sin cobro (plan gratuito).';
comment on column public.organization_subscriptions.plan_started_on is
  'Día en que el negocio entró a su plan actual. Con plans.price_lock_months da el fin del precio fijo.';

-- ── Funciones del administrador (esquema private, sin EXECUTE para ningún rol de la API) ──
-- security invoker: solo hacen algo con los privilegios de quien las ejecuta, que es el administrador (postgres) en
-- el Editor de SQL de Supabase o con `pnpm admin:set-plan` (CLI de Supabase con la sesión del administrador). Cada
-- cambio deja UNA entrada en la bitácora del negocio, con autor "CierreFlow".

-- Asigna o renueva un plan. El mismo plan con otra fecha (y activo) es una renovación.
create function private.admin_set_plan(
  p_organization_id uuid,
  p_plan_code text,
  p_paid_until date,
  p_reference text default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_sub public.organization_subscriptions%rowtype;
  v_old_plan public.plans%rowtype;
  v_plan public.plans%rowtype;
  v_tz text;
  v_today date;
  v_reference text := nullif(trim(p_reference), '');
  v_action text;
  v_terms record;
  v_audit_mark bigint;
begin
  select * into v_sub from public.organization_subscriptions s
  where s.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'No hay ningún negocio con el id %.', p_organization_id using errcode = 'P0002';
  end if;

  select * into v_plan from public.plans p where p.code = lower(trim(p_plan_code)) and p.is_active;
  if not found then
    raise exception 'No existe el plan "%". Planes disponibles: %.', p_plan_code,
      (select string_agg(p.code, ', ' order by p.sort_order) from public.plans p where p.is_active)
      using errcode = '22023';
  end if;
  select * into v_old_plan from public.plans p where p.id = v_sub.plan_id;

  select coalesce(st.timezone, 'America/Mexico_City') into v_tz
  from public.organization_settings st where st.organization_id = p_organization_id;
  v_today := (now() at time zone coalesce(v_tz, 'America/Mexico_City'))::date;

  if char_length(v_reference) > 200 then
    raise exception 'La referencia del pago tiene máximo 200 caracteres.' using errcode = '22023';
  end if;

  if v_plan.price_monthly > 0 then
    if p_paid_until is null then
      raise exception 'Indica hasta qué día queda pagado el plan %.', v_plan.name using errcode = '22023';
    end if;
    if p_paid_until < v_today then
      raise exception 'La fecha "pagado hasta" (%) ya pasó. Revisa la fecha.', p_paid_until using errcode = '22023';
    end if;
    if p_paid_until > v_today + 400 then
      raise exception 'La fecha "pagado hasta" (%) está a más de 13 meses. Revisa que el año sea correcto.',
        p_paid_until using errcode = '22023';
    end if;
    -- La aceptación del Owner cuenta como la del negocio: sin ella no se cobra.
    select * into v_terms from private.organization_terms_status(p_organization_id);
    if v_terms.accepted_at is null then
      raise exception 'El propietario de este negocio todavía no acepta los Términos y condiciones vigentes (versión %). Pídele que entre a CierreFlow y los acepte; después repite el comando.',
        v_terms.current_version;
    end if;
  elsif p_paid_until is not null then
    raise exception 'El plan % no tiene cobro: no lleva fecha "pagado hasta".', v_plan.name using errcode = '22023';
  end if;

  v_action := case when v_sub.plan_id = v_plan.id and v_sub.status = 'active' and v_plan.price_monthly > 0
                   then 'plan_renew' else 'plan_assign' end;

  v_audit_mark := coalesce((select max(a.id) from public.audit_logs a), 0);
  update public.organization_subscriptions s
  set plan_id = v_plan.id,
      status = 'active',
      paid_until = p_paid_until,
      plan_started_on = case when v_sub.plan_id = v_plan.id then v_sub.plan_started_on else v_today end,
      cancel_at = null,
      provider = case when v_plan.price_monthly > 0 then 'manual' end,
      provider_reference = v_reference
  where s.organization_id = p_organization_id;

  -- El trigger genérico registró el cambio de columnas (sin autor). Se reemplaza por una entrada clara.
  delete from public.audit_logs a
  where a.id > v_audit_mark and a.organization_id = p_organization_id and a.table_name = 'organization_subscriptions';
  insert into public.audit_logs (organization_id, actor_id, actor_label, action, table_name, record_id, subject_label,
                                 changes)
  values (p_organization_id, null, 'CierreFlow', v_action, 'organization_subscriptions', p_organization_id::text,
          v_plan.name,
          jsonb_build_object('plan', jsonb_build_array(v_old_plan.name, v_plan.name),
                             'status', jsonb_build_array(v_sub.status, 'active'),
                             'paid_until', jsonb_build_array(v_sub.paid_until, p_paid_until)));

  return jsonb_build_object(
    'organization_id', p_organization_id,
    'action', v_action,
    'plan', v_plan.name,
    'status', 'active',
    'paid_until', p_paid_until,
    'previous', jsonb_build_object('plan', v_old_plan.name, 'status', v_sub.status, 'paid_until', v_sub.paid_until));
end;
$$;

comment on function private.admin_set_plan(uuid, text, date, text) is
  'Solo el administrador (pnpm admin:set-plan o Editor de SQL). Asigna o renueva el plan de un negocio con su '
  'fecha "pagado hasta" y lo registra en la bitácora. docs/OPERACION-PILOTO.md §5C.';
revoke all on function private.admin_set_plan(uuid, text, date, text) from public, anon, authenticated, service_role;

-- Cancela: efectiva al terminar el último día pagado (o el día indicado, p. ej. hoy si pidió la garantía); después
-- hay 30 días para exportar los datos. Si el pago ya venció (cancelación por falta de pago), el servicio termina HOY,
-- para que los 30 días para exportar cuenten desde mañana (Términos §2), sin mover "pagado hasta".
create function private.admin_cancel_plan(p_organization_id uuid, p_service_ends_on date default null)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_sub public.organization_subscriptions%rowtype;
  v_plan public.plans%rowtype;
  v_tz text;
  v_today date;
  v_last date;
  v_ends date;
  v_audit_mark bigint;
begin
  select * into v_sub from public.organization_subscriptions s
  where s.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'No hay ningún negocio con el id %.', p_organization_id using errcode = 'P0002';
  end if;
  if v_sub.status = 'canceled' then
    raise exception 'El plan de este negocio ya está cancelado.';
  end if;
  select * into v_plan from public.plans p where p.id = v_sub.plan_id;

  select coalesce(st.timezone, 'America/Mexico_City') into v_tz
  from public.organization_settings st where st.organization_id = p_organization_id;
  v_tz := coalesce(v_tz, 'America/Mexico_City');
  v_today := (now() at time zone v_tz)::date;
  -- Último día de servicio: el pagado, o hoy si no tiene fecha o si su pago ya venció.
  v_last := greatest(coalesce(v_sub.paid_until, v_today), v_today);
  v_ends := coalesce(p_service_ends_on, v_last);
  if v_ends < v_today or v_ends > v_last then
    raise exception 'El servicio puede terminar entre hoy y el último día pagado (%).', v_last using errcode = '22023';
  end if;

  v_audit_mark := coalesce((select max(a.id) from public.audit_logs a), 0);
  update public.organization_subscriptions s
  set status = 'canceled',
      -- Solo baja si termina antes de lo pagado (la garantía devuelve el mes); nunca sube.
      paid_until = case when v_sub.paid_until is not null and v_ends < v_sub.paid_until then v_ends
                        else v_sub.paid_until end,
      cancel_at = (v_ends + 1)::timestamp at time zone v_tz
  where s.organization_id = p_organization_id;

  delete from public.audit_logs a
  where a.id > v_audit_mark and a.organization_id = p_organization_id and a.table_name = 'organization_subscriptions';
  insert into public.audit_logs (organization_id, actor_id, actor_label, action, table_name, record_id, subject_label,
                                 changes)
  values (p_organization_id, null, 'CierreFlow', 'plan_cancel', 'organization_subscriptions', p_organization_id::text,
          v_plan.name,
          jsonb_build_object('status', jsonb_build_array(v_sub.status, 'canceled'),
                             'paid_until', jsonb_build_array(v_sub.paid_until,
                                                             case when v_sub.paid_until is not null
                                                                       and v_ends < v_sub.paid_until then v_ends
                                                                  else v_sub.paid_until end),
                             'service_ends_on', jsonb_build_array(null, v_ends)));

  return jsonb_build_object(
    'organization_id', p_organization_id,
    'action', 'plan_cancel',
    'plan', v_plan.name,
    'service_ends_on', v_ends,
    'export_until', v_ends + 30);
end;
$$;

comment on function private.admin_cancel_plan(uuid, date) is
  'Solo el administrador. Cancela el plan: el servicio sigue hasta "pagado hasta" (o hasta p_service_ends_on, entre '
  'hoy y esa fecha; p. ej. hoy con la garantía) y después hay 30 días para exportar los datos (Términos y '
  'condiciones). docs/OPERACION-PILOTO.md §5C.';
revoke all on function private.admin_cancel_plan(uuid, date) from public, anon, authenticated, service_role;

-- Buscar negocios por nombre, correo del dueño o id (para encontrar el id antes de asignar el plan).
create function private.admin_find_organizations(p_search text)
returns table (
  organization_id uuid,
  name text,
  owner_email text,
  plan text,
  status text,
  paid_until date,
  terms_accepted boolean,
  created_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select o.id, o.name, pr.email, p.name, s.status, s.paid_until,
         exists (select 1 from public.terms_acceptances a
                 where a.user_id = m.user_id
                   and a.terms_version = (select max(t.version) from public.terms_versions t)),
         o.created_at
  from public.organizations o
  join public.organization_members m on m.organization_id = o.id and m.role = 'owner'
  join public.profiles pr on pr.id = m.user_id
  join public.organization_subscriptions s on s.organization_id = o.id
  join public.plans p on p.id = s.plan_id
  where o.id::text = trim(p_search)
     or strpos(lower(o.name), lower(trim(p_search))) > 0
     or strpos(lower(pr.email), lower(trim(p_search))) > 0
  order by o.name, o.id
  limit 20;
$$;

comment on function private.admin_find_organizations(text) is
  'Solo el administrador. Negocios cuyo nombre o correo del dueño contiene el texto, o con ese id (máximo 20).';
revoke all on function private.admin_find_organizations(text) from public, anon, authenticated, service_role;
-- `supabase db query --remote --read-only` (lo que usa `pnpm admin:set-plan --produccion` para leer) corre como
-- supabase_read_only_user, que ya puede leer todas las tablas (pg_read_all_data) pero no ejecutar esta función. No es
-- un rol de la API (PostgREST no lo usa) y la función solo lee, así que no da acceso a nada nuevo.
grant execute on function private.admin_find_organizations(text) to supabase_read_only_user;

-- ════════════════════════════════════════════════════════════════════════════
-- 3. EXPORTAR DATOS (Owner y Admin)
-- ════════════════════════════════════════════════════════════════════════════
-- security invoker: la RLS de quien llama sigue aplicando; además, antes de nada, se exige Owner o Admin (un Member
-- ve los datos para trabajar, pero no los exporta). Lotes por id (p_after = último id recibido; p_limit 1..1000).
-- No se exporta lo que está en la papelera (contactos y oportunidades borrados, ni lo ligado a ellos).

create function public.export_contacts(p_organization_id uuid, p_after uuid default null, p_limit integer default 500)
returns table (
  id uuid,
  first_name text,
  last_name text,
  email text,
  phone text,
  company_name text,
  job_title text,
  source text,
  owner_name text,
  notes text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not private.has_org_role(p_organization_id, array['owner', 'admin']) then
    raise exception 'Solo el propietario o un administrador del negocio pueden exportar los datos.'
      using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'Cada lote es de 1 a 1,000 filas.' using errcode = '22023';
  end if;
  return query
    select c.id, c.first_name, c.last_name, c.email, c.phone, c.company_name, c.job_title, c.source,
           coalesce(nullif(trim(o.full_name), ''), o.email), c.notes, c.created_at, c.updated_at
    from public.contacts c
    left join public.profiles o on o.id = c.owner_id
    where c.organization_id = p_organization_id
      and c.deleted_at is null
      and (p_after is null or c.id > p_after)
    order by c.id
    limit p_limit;
end;
$$;

create function public.export_leads(p_organization_id uuid, p_after uuid default null, p_limit integer default 500)
returns table (
  id uuid,
  title text,
  contact_name text,
  contact_phone text,
  stage_name text,
  status text,
  value numeric,
  next_follow_up_at timestamptz,
  closed_at timestamptz,
  lost_reason text,
  owner_name text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not private.has_org_role(p_organization_id, array['owner', 'admin']) then
    raise exception 'Solo el propietario o un administrador del negocio pueden exportar los datos.'
      using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'Cada lote es de 1 a 1,000 filas.' using errcode = '22023';
  end if;
  return query
    select l.id, l.title, c.display_name, c.phone, s.name, l.status, l.value, l.next_follow_up_at, l.closed_at,
           l.lost_reason, coalesce(nullif(trim(o.full_name), ''), o.email), l.created_at, l.updated_at
    from public.leads l
    join public.contacts c on c.organization_id = l.organization_id and c.id = l.contact_id
    join public.pipeline_stages s on s.id = l.stage_id
    left join public.profiles o on o.id = l.owner_id
    where l.organization_id = p_organization_id
      and l.deleted_at is null
      and c.deleted_at is null
      and (p_after is null or l.id > p_after)
    order by l.id
    limit p_limit;
end;
$$;

create function public.export_tasks(p_organization_id uuid, p_after uuid default null, p_limit integer default 500)
returns table (
  id uuid,
  title text,
  description text,
  status text,
  priority text,
  due_at timestamptz,
  completed_at timestamptz,
  contact_name text,
  lead_title text,
  assignees text,
  created_by_name text,
  created_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not private.has_org_role(p_organization_id, array['owner', 'admin']) then
    raise exception 'Solo el propietario o un administrador del negocio pueden exportar los datos.'
      using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'Cada lote es de 1 a 1,000 filas.' using errcode = '22023';
  end if;
  return query
    select t.id, t.title, t.description, t.status, t.priority, t.due_at, t.completed_at,
           coalesce(c.display_name, lc.display_name), l.title,
           (select string_agg(coalesce(nullif(trim(p.full_name), ''), p.email), ', '
                              order by coalesce(nullif(trim(p.full_name), ''), p.email))
            from public.task_assignments ta
            join public.profiles p on p.id = ta.user_id
            where ta.organization_id = t.organization_id and ta.task_id = t.id),
           coalesce(nullif(trim(cb.full_name), ''), cb.email), t.created_at
    from public.tasks t
    left join public.contacts c on c.organization_id = t.organization_id and c.id = t.contact_id
    left join public.leads l on l.organization_id = t.organization_id and l.id = t.lead_id
    left join public.contacts lc on lc.organization_id = l.organization_id and lc.id = l.contact_id
    left join public.profiles cb on cb.id = t.created_by
    where t.organization_id = p_organization_id
      and (t.contact_id is null or c.deleted_at is null)
      and (t.lead_id is null or (l.deleted_at is null and lc.deleted_at is null))
      and (p_after is null or t.id > p_after)
    order by t.id
    limit p_limit;
end;
$$;

create function public.export_activities(p_organization_id uuid, p_after uuid default null, p_limit integer default 500)
returns table (
  id uuid,
  type text,
  occurred_at timestamptz,
  body text,
  contact_name text,
  lead_title text,
  author_name text,
  created_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not private.has_org_role(p_organization_id, array['owner', 'admin']) then
    raise exception 'Solo el propietario o un administrador del negocio pueden exportar los datos.'
      using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'Cada lote es de 1 a 1,000 filas.' using errcode = '22023';
  end if;
  -- Un cambio de etapa guarda las etapas en metadata (private.log_stage_change) y en body solo el motivo de pérdida:
  -- se exporta como "De Nuevo a Ganado" (y el motivo, si lo hay), igual que lo muestra el historial.
  return query
    select a.id, a.type, a.occurred_at,
           case when a.type = 'stage_change' then
                  concat_ws('. ',
                            format('De %s a %s', coalesce(a.metadata ->> 'from_stage_name', 'otra etapa'),
                                   coalesce(a.metadata ->> 'to_stage_name', 'otra etapa')),
                            'Motivo: ' || nullif(trim(a.body), ''))
                else a.body end,
           coalesce(c.display_name, lc.display_name), l.title,
           coalesce(nullif(trim(p.full_name), ''), p.email), a.created_at
    from public.activities a
    left join public.contacts c on c.organization_id = a.organization_id and c.id = a.contact_id
    left join public.leads l on l.organization_id = a.organization_id and l.id = a.lead_id
    left join public.contacts lc on lc.organization_id = l.organization_id and lc.id = l.contact_id
    left join public.profiles p on p.id = a.created_by
    where a.organization_id = p_organization_id
      and (a.contact_id is null or c.deleted_at is null)
      and (a.lead_id is null or (l.deleted_at is null and lc.deleted_at is null))
      and (p_after is null or a.id > p_after)
    order by a.id
    limit p_limit;
end;
$$;

comment on function public.export_contacts(uuid, uuid, integer) is
  'Exportar (Owner/Admin): contactos fuera de la papelera, por lotes ordenados por id. docs/API.md §4.6.';
comment on function public.export_leads(uuid, uuid, integer) is
  'Exportar (Owner/Admin): oportunidades fuera de la papelera, con contacto, etapa y responsable, por lotes.';
comment on function public.export_tasks(uuid, uuid, integer) is
  'Exportar (Owner/Admin): tareas (sin las ligadas a algo en la papelera), con responsables, por lotes.';
comment on function public.export_activities(uuid, uuid, integer) is
  'Exportar (Owner/Admin): historial (sin lo ligado a algo en la papelera), con autor, por lotes.';

revoke all on function public.export_contacts(uuid, uuid, integer) from public, anon;
revoke all on function public.export_leads(uuid, uuid, integer) from public, anon;
revoke all on function public.export_tasks(uuid, uuid, integer) from public, anon;
revoke all on function public.export_activities(uuid, uuid, integer) from public, anon;
grant execute on function public.export_contacts(uuid, uuid, integer) to authenticated;
grant execute on function public.export_leads(uuid, uuid, integer) to authenticated;
grant execute on function public.export_tasks(uuid, uuid, integer) to authenticated;
grant execute on function public.export_activities(uuid, uuid, integer) to authenticated;

-- Inicio de una exportación: cuenta lo que se va a exportar y deja UNA entrada en la bitácora con solo conteos.
-- definer: escribe en audit_logs, donde nadie tiene privilegio de escritura (SECURITY.md §3). Antes de nada exige
-- Owner/Admin de ese negocio. Los conteos usan los mismos filtros que export_*.
create function public.start_data_export(p_organization_id uuid, p_format text, p_entities text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_counts jsonb := '{}'::jsonb;
begin
  if v_uid is null or not private.has_org_role(p_organization_id, array['owner', 'admin']) then
    raise exception 'Solo el propietario o un administrador del negocio pueden exportar los datos.'
      using errcode = '42501';
  end if;
  if p_format is null or p_format not in ('xlsx', 'csv') then
    raise exception 'El formato debe ser xlsx o csv.' using errcode = '22023';
  end if;
  if p_entities is null or cardinality(p_entities) = 0
     or not (p_entities <@ array['contacts', 'leads', 'tasks', 'activities']) then
    raise exception 'Elige qué exportar: contactos, oportunidades, tareas o actividades.' using errcode = '22023';
  end if;

  if 'contacts' = any (p_entities) then
    v_counts := v_counts || jsonb_build_object('contacts', (
      select count(*) from public.contacts c
      where c.organization_id = p_organization_id and c.deleted_at is null));
  end if;
  if 'leads' = any (p_entities) then
    v_counts := v_counts || jsonb_build_object('leads', (
      select count(*) from public.leads l
      join public.contacts c on c.organization_id = l.organization_id and c.id = l.contact_id
      where l.organization_id = p_organization_id and l.deleted_at is null and c.deleted_at is null));
  end if;
  if 'tasks' = any (p_entities) then
    v_counts := v_counts || jsonb_build_object('tasks', (
      select count(*) from public.tasks t
      left join public.contacts c on c.organization_id = t.organization_id and c.id = t.contact_id
      left join public.leads l on l.organization_id = t.organization_id and l.id = t.lead_id
      left join public.contacts lc on lc.organization_id = l.organization_id and lc.id = l.contact_id
      where t.organization_id = p_organization_id
        and (t.contact_id is null or c.deleted_at is null)
        and (t.lead_id is null or (l.deleted_at is null and lc.deleted_at is null))));
  end if;
  if 'activities' = any (p_entities) then
    v_counts := v_counts || jsonb_build_object('activities', (
      select count(*) from public.activities a
      left join public.contacts c on c.organization_id = a.organization_id and c.id = a.contact_id
      left join public.leads l on l.organization_id = a.organization_id and l.id = a.lead_id
      left join public.contacts lc on lc.organization_id = l.organization_id and lc.id = l.contact_id
      where a.organization_id = p_organization_id
        and (a.contact_id is null or c.deleted_at is null)
        and (a.lead_id is null or (l.deleted_at is null and lc.deleted_at is null))));
  end if;

  insert into public.audit_logs (organization_id, actor_id, actor_label, action, table_name, record_id, changes)
  values (p_organization_id, v_uid, private.profile_label(v_uid), 'data_export', 'organizations',
          p_organization_id::text, v_counts || jsonb_build_object('format', p_format));

  return v_counts;
end;
$$;

comment on function public.start_data_export(uuid, text, text[]) is
  'Owner/Admin. Registra una exportación en la bitácora (formato y conteos, sin datos personales) y devuelve los '
  'conteos. docs/API.md §4.6.';
revoke all on function public.start_data_export(uuid, text, text[]) from public, anon;
grant execute on function public.start_data_export(uuid, text, text[]) to authenticated;

-- ════════════════════════════════════════════════════════════════════════════
-- 4. BORRADO DE CUENTAS: motivo "terminó el servicio"
-- ════════════════════════════════════════════════════════════════════════════
-- Al terminar el servicio (el cliente canceló o dejó de pagar) y pasar los 30 días para exportar, los datos se
-- borran con el mismo procedimiento (Términos y condiciones §5; OPERACION-PILOTO.md §5C). No es una solicitud ARCO,
-- así que se registra con su propio motivo. La función es idéntica a la de 20261119000000_account_deletion.sql salvo
-- la validación del motivo.
alter table public.account_deletions drop constraint account_deletions_reason_check;
alter table public.account_deletions add constraint account_deletions_reason_check
  check (reason in ('arco_request', 'service_ended', 'test_account'));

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
  if p_reason is null or p_reason not in ('arco_request', 'service_ended', 'test_account') then
    raise exception 'El motivo debe ser ''arco_request'' (solicitud de cancelación), ''service_ended'' (terminó el servicio y pasaron los 30 días para exportar) o ''test_account'' (cuenta de prueba).';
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
  'demás negocios. Registra la cancelación en account_deletions sin datos personales. Motivo: arco_request, '
  'service_ended o test_account. OPERACION-PILOTO.md §5 y §5C.';
revoke all on function private.delete_account(text, integer, text) from public, anon, authenticated;
