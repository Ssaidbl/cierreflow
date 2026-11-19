-- Lectura cruzada entre organizaciones (docs/SECURITY.md §6, pruebas 7 a 11).
begin;
\ir _fixtures.psql

select plan(47);

-- Datos adicionales: una tarea y una invitación en cada organización.
insert into public.tasks (organization_id, title, created_by) values
  (:'org_a', 'Tarea A', :'owner_a'),
  (:'org_b', 'Tarea B', :'owner_b');
-- La Org A ya tiene 3 de 3 miembros: desde la sesión 7 la base no acepta una invitación vigente ahí,
-- así que la de A es una vencida (sigue siendo una fila que solo Owner/Admin de A deben ver).
insert into public.organization_invitations (organization_id, email, role, token_hash, invited_by, expires_at, created_at) values
  (:'org_a', 'nuevo.a@example.com', 'member', 'hash-a', :'owner_a', now() - interval '1 day', now() - interval '8 days'),
  (:'org_b', 'nuevo.b@example.com', 'member', 'hash-b', :'owner_b', now() + interval '7 days', now());

-- 7. anon: sin privilegios en ninguna tabla.
select pg_temp.login_anon();
select throws_ok('select 1 from public.profiles', '42501', null, 'anon: profiles denegado');
select throws_ok('select 1 from public.plans', '42501', null, 'anon: plans denegado');
select throws_ok('select 1 from public.organizations', '42501', null, 'anon: organizations denegado');
select throws_ok('select 1 from public.organization_members', '42501', null, 'anon: organization_members denegado');
select throws_ok('select 1 from public.organization_invitations', '42501', null, 'anon: organization_invitations denegado');
select throws_ok('select 1 from public.organization_settings', '42501', null, 'anon: organization_settings denegado');
select throws_ok('select 1 from public.organization_subscriptions', '42501', null, 'anon: organization_subscriptions denegado');
select throws_ok('select 1 from public.pipelines', '42501', null, 'anon: pipelines denegado');
select throws_ok('select 1 from public.pipeline_stages', '42501', null, 'anon: pipeline_stages denegado');
select throws_ok('select 1 from public.tasks', '42501', null, 'anon: tasks denegado');
select throws_ok('select 1 from public.audit_logs', '42501', null, 'anon: audit_logs denegado');
select throws_ok('select 1 from public.usage_events', '42501', null, 'anon: usage_events denegado');

-- 8. outsider: 0 filas de organizaciones; solo su perfil y los planes.
select pg_temp.login_as(:'outsider');
select is((select count(*)::int from public.organizations), 0, 'outsider: 0 organizaciones');
select is((select count(*)::int from public.organization_members), 0, 'outsider: 0 membresías');
select is((select count(*)::int from public.organization_settings), 0, 'outsider: 0 configuraciones');
select is((select count(*)::int from public.organization_subscriptions), 0, 'outsider: 0 suscripciones');
select is((select count(*)::int from public.pipelines), 0, 'outsider: 0 embudos');
select is((select count(*)::int from public.pipeline_stages), 0, 'outsider: 0 etapas');
select is((select count(*)::int from public.tasks), 0, 'outsider: 0 tareas');
select is((select count(*)::int from public.audit_logs), 0, 'outsider: 0 registros de auditoría');
select is((select count(*)::int from public.usage_events), 0, 'outsider: 0 eventos de uso');
select is((select array_agg(id) from public.profiles), array[:'outsider'::uuid], 'outsider: solo ve su perfil');
select is((select array_agg(code order by sort_order) from public.plans), array['free', 'fundador'], 'outsider: ve el catálogo de planes (free y fundador)');

-- 9. member_a: nada de la Org B.
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.organizations where id = :'org_b'), 0, 'member_a: no ve la Org B');
select is((select count(*)::int from public.organization_members where organization_id = :'org_b'), 0, 'member_a: no ve miembros de B');
select is((select count(*)::int from public.organization_settings where organization_id = :'org_b'), 0, 'member_a: no ve configuración de B');
select is((select count(*)::int from public.pipelines where organization_id = :'org_b'), 0, 'member_a: no ve embudos de B');
select is((select count(*)::int from public.pipeline_stages where organization_id = :'org_b'), 0, 'member_a: no ve etapas de B');
select is((select count(*)::int from public.tasks where organization_id = :'org_b'), 0, 'member_a: no ve tareas de B');
-- …y sí ve lo de la Org A.
select is((select array_agg(id) from public.organizations), array[:'org_a'::uuid], 'member_a: ve solo la Org A');
select is((select count(*)::int from public.organization_members), 3, 'member_a: ve a los 3 miembros de A');
select is((select count(*)::int from public.organization_settings), 1, 'member_a: ve la configuración de A');
select is((select count(*)::int from public.pipeline_stages), 6, 'member_a: ve las 6 etapas de A');
select is((select count(*)::int from public.tasks), 1, 'member_a: ve la tarea de A');

-- 10. Perfiles: compañeros sí, otras organizaciones no.
select set_eq('select id from public.profiles',
  format('values (%L::uuid), (%L::uuid), (%L::uuid)', :'owner_a', :'admin_a', :'member_a'),
  'member_a: ve los perfiles de su equipo');
select is((select count(*)::int from public.profiles where id = :'owner_b'), 0, 'member_a: no ve el perfil de owner_b');

-- 11. member_a no ve plan, uso, bitácora ni invitaciones; admin_a solo los de A.
select is((select count(*)::int from public.organization_subscriptions), 0, 'member_a: 0 suscripciones');
select is((select count(*)::int from public.usage_events), 0, 'member_a: 0 eventos de uso');
select is((select count(*)::int from public.audit_logs), 0, 'member_a: 0 registros de auditoría');
select is((select count(*)::int from public.organization_invitations), 0, 'member_a: 0 invitaciones');

select pg_temp.login_as(:'admin_a');
select is((select array_agg(organization_id) from public.organization_subscriptions), array[:'org_a'::uuid], 'admin_a: solo la suscripción de A');
select ok((select count(*) > 0 from public.usage_events), 'admin_a: ve eventos de uso de A');
select is((select count(*)::int from public.usage_events where organization_id <> :'org_a'), 0, 'admin_a: ningún evento de uso de B');
select ok((select count(*) > 0 from public.audit_logs), 'admin_a: ve la bitácora de A');
select is((select count(*)::int from public.audit_logs where organization_id <> :'org_a'), 0, 'admin_a: ninguna entrada de bitácora de B');
select is((select array_agg(email) from public.organization_invitations), array['nuevo.a@example.com'], 'admin_a: solo invitaciones de A');
select throws_ok('select token_hash from public.organization_invitations', '42501', null,
  'admin_a: no puede leer token_hash');

select * from finish();
rollback;
