-- Pruebas meta (docs/SECURITY.md §6, pruebas 1 a 5) y de estructura general.
begin;
create extension if not exists pgtap with schema extensions;

select plan(42);

-- Tablas del esquema public en esta etapa.
select tables_are('public', array[
  'profiles', 'plans', 'organizations', 'organization_members', 'organization_invitations',
  'organization_settings', 'organization_subscriptions', 'pipelines', 'pipeline_stages',
  'tasks', 'task_assignments', 'audit_logs', 'usage_events', 'contacts', 'activities', 'leads',
  'account_deletions', 'business_sectors', 'sector_message_templates', 'message_templates', 'contact_imports',
  'terms_versions', 'terms_acceptances', 'payment_requests', 'payments', 'payment_webhook_events', 'quote_links'
], 'public contiene exactamente las tablas del diseño');

-- 1. RLS activada en todas las tablas de public.
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  0, 'meta 1: todas las tablas de public tienen RLS');

-- 2. Cada tabla tiene exactamente las políticas documentadas.
select policies_are('public', 'profiles', array['profiles_select', 'profiles_update']);
select policies_are('public', 'plans', array['plans_select']);
select policies_are('public', 'organizations', array['organizations_select', 'organizations_update']);
select policies_are('public', 'organization_members',
  array['organization_members_select', 'organization_members_delete']);
select policies_are('public', 'organization_invitations', array[
  'organization_invitations_select', 'organization_invitations_insert',
  'organization_invitations_update', 'organization_invitations_delete']);
select policies_are('public', 'organization_settings',
  array['organization_settings_select', 'organization_settings_update']);
select policies_are('public', 'organization_subscriptions', array['organization_subscriptions_select']);
select policies_are('public', 'pipelines',
  array['pipelines_select', 'pipelines_insert', 'pipelines_update', 'pipelines_delete']);
select policies_are('public', 'pipeline_stages', array[
  'pipeline_stages_select', 'pipeline_stages_insert', 'pipeline_stages_update', 'pipeline_stages_delete']);
select policies_are('public', 'tasks', array['tasks_select', 'tasks_insert', 'tasks_update', 'tasks_delete']);
select policies_are('public', 'task_assignments', array[
  'task_assignments_select', 'task_assignments_insert', 'task_assignments_delete']);
select policies_are('public', 'contacts', array[
  'contacts_select', 'contacts_insert', 'contacts_update']);
select policies_are('public', 'leads', array[
  'leads_select', 'leads_insert', 'leads_update']);
select policies_are('public', 'activities', array[
  'activities_select', 'activities_insert', 'activities_update', 'activities_delete']);
select policies_are('public', 'audit_logs', array['audit_logs_select']);
select policies_are('public', 'usage_events', array['usage_events_select']);
select policies_are('public', 'business_sectors', array['business_sectors_select']);
select policies_are('public', 'sector_message_templates', array['sector_message_templates_select']);
select policies_are('public', 'message_templates', array[
  'message_templates_select', 'message_templates_insert', 'message_templates_update', 'message_templates_delete']);
select policies_are('public', 'contact_imports', array['contact_imports_select']);
select policies_are('public', 'terms_versions', array['terms_versions_select']);
select policies_are('public', 'terms_acceptances', array['terms_acceptances_select', 'terms_acceptances_insert']);
select policies_are('public', 'payment_requests', array[
  'payment_requests_select', 'payment_requests_insert', 'payment_requests_delete']);
select policies_are('public', 'payments', array['payments_select']);
select policies_are('public', 'payment_webhook_events', array[]::text[]);
select policies_are('public', 'quote_links', array['quote_links_select', 'quote_links_insert', 'quote_links_update']);

-- Todas las políticas son solo para `authenticated`.
select is(
  (select count(*)::int from pg_policies where schemaname = 'public' and roles <> '{authenticated}'),
  0, 'todas las políticas aplican solo a authenticated');

-- Las políticas usan (select auth.uid()), nunca auth.uid() directo.
select is(
  (select count(*)::int from pg_policies where schemaname = 'public' and (
     (qual ~ 'auth\.uid\(\)' and regexp_replace(qual, 'SELECT auth\.uid\(\)', '', 'g') ~ 'auth\.uid\(\)')
     or (with_check ~ 'auth\.uid\(\)'
         and regexp_replace(with_check, 'SELECT auth\.uid\(\)', '', 'g') ~ 'auth\.uid\(\)'))),
  0, 'las políticas envuelven auth.uid() en un select');

-- Cada operación permitida a authenticated tiene su política (si no, queda denegada sin privilegio).
select is(
  (select count(*)::int
   from (select c.oid, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r') t
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) as op(name)
   where (case when op.name = 'DELETE' then has_table_privilege('authenticated', t.oid, op.name)
               else has_any_column_privilege('authenticated', t.oid, op.name) end)
     and not exists (select 1 from pg_policies p
                     where p.schemaname = 'public' and p.tablename = t.relname
                       and p.cmd in (op.name, 'ALL'))),
  0, 'meta: toda operación con privilegio para authenticated tiene política');

-- 3. anon no tiene ningún privilegio sobre tablas de public.
select is(
  (select count(*)::int
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(name)
   where n.nspname = 'public' and c.relkind in ('r', 'v', 'm')
     and (has_table_privilege('anon', c.oid, p.name)
          or (p.name in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
              and has_any_column_privilege('anon', c.oid, p.name)))),
  0, 'meta 3: anon no tiene privilegios sobre tablas de public');

-- authenticated nunca tiene TRUNCATE, REFERENCES ni TRIGGER.
select is(
  (select count(*)::int
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   cross join (values ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as p(name)
   where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('authenticated', c.oid, p.name)),
  0, 'authenticated no tiene TRUNCATE, REFERENCES ni TRIGGER');

-- 4. authenticated no puede actualizar columnas protegidas.
select is(
  (select coalesce(array_agg((c.table_name || '.' || c.column_name)::text order by c.table_name, c.column_name), '{}')
   from information_schema.columns c
   where c.table_schema = 'public'
     and (c.column_name in ('id', 'organization_id', 'user_id', 'created_by', 'created_at', 'role',
                            'deleted_by', 'invited_by', 'token_hash', 'is_default', 'stage_type',
                            'completed_at', 'completed_by', 'pipeline_id', 'accepted_at', 'accepted_by',
                            'expires_at', 'plan_id', 'actor_id', 'actor_label', 'subject_label',
                            'display_name', 'email_normalized', 'search_text',
                            'lead_id', 'closed_at', 'stage_changed_at')
          or (c.table_name = 'profiles' and c.column_name = 'email')
          or (c.table_name = 'leads' and c.column_name = 'status'))
     and has_column_privilege('authenticated', format('public.%I', c.table_name), c.column_name, 'UPDATE')),
  '{}'::text[], 'meta 4: authenticated no tiene UPDATE sobre columnas protegidas');

-- 5. Toda función security definer de public y private fija search_path = ''.
select is(
  (select coalesce(array_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text), '{}')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prosecdef
     and not ('search_path=""' = any(coalesce(p.proconfig, '{}')))),
  '{}'::text[], 'meta 5: funciones security definer con search_path vacío');

-- Funciones invoker de public y private también fijan search_path (defensa en profundidad).
select is(
  (select coalesce(array_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text), '{}')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private')
     and not ('search_path=""' = any(coalesce(p.proconfig, '{}')))),
  '{}'::text[], 'todas las funciones propias fijan search_path vacío');

-- anon solo puede ejecutar get_invitation en public.
select is(
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'EXECUTE')),
  array['get_invitation'], 'anon solo ejecuta get_invitation');

-- authenticated ejecuta solo las RPC documentadas en public.
select is(
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  array['accept_invitation', 'accept_terms', 'add_pipeline_stage', 'apply_sector_template', 'change_member_role',
        'create_invitation', 'create_organization', 'create_quote_link', 'create_task', 'dashboard_pipeline_value',
        'dashboard_recent_activity', 'dashboard_summary', 'export_activities', 'export_contacts', 'export_leads',
        'export_tasks', 'find_contact_duplicates', 'get_invitation', 'get_terms_status', 'import_contacts',
        'quick_add_lead', 'reorder_pipeline_stages', 'search_contacts', 'search_leads', 'start_data_export',
        'transfer_ownership', 'unpaid_charges', 'update_task'],
  'authenticated solo ejecuta las RPC documentadas');

-- En private, authenticated solo ejecuta las funciones auxiliares de RLS; anon no tiene acceso.
select is(
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  array['has_org_role', 'is_org_member', 'shares_org_with'],
  'authenticated solo ejecuta las funciones auxiliares de RLS en private');

select ok(not has_schema_privilege('anon', 'private', 'USAGE'), 'anon no tiene USAGE sobre private');

-- Las vistas de public respetan la RLS de quien consulta (security_invoker), nunca la del dueño.
select is(
  (select coalesce(array_agg(c.relname::text order by c.relname), '{}')
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'v'
     and not coalesce('security_invoker=true' = any(c.reloptions), false)),
  '{}'::text[], 'todas las vistas de public son security_invoker');

-- Perfiles automáticos al registrarse.
select has_trigger('auth', 'users', 'on_auth_user_created', 'auth.users crea el perfil al registrarse');

select * from finish();
rollback;
