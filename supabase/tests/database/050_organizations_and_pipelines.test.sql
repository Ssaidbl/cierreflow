-- create_organization, límites del plan e integridad del embudo
-- (docs/SECURITY.md §6, pruebas 26, 33, 37 y 38).
begin;
\ir _fixtures.psql

select plan(32);

-- ── 26. create_organization ─────────────────────────────────────────────────
select pg_temp.login_anon();
select throws_ok($$select public.create_organization('Negocio anónimo')$$, '42501', null,
  'anon no puede crear organizaciones');

-- Lo que crea para la Org A: exactamente 1 de cada cosa y 6 etapas.
select pg_temp.logout();
select is((select count(*)::int from public.organizations where id = :'org_a'), 1, '1 organización');
select results_eq(format($$select user_id, role from public.organization_members where organization_id = %L$$, :'org_a')
                  || $$ and role = 'owner'$$,
  format($$values (%L::uuid, 'owner'::text)$$, :'owner_a'), '1 membresía owner (el creador)');
select is((select count(*)::int from public.organization_settings where organization_id = :'org_a'), 1, '1 configuración');
select results_eq(format($$select timezone, locale, currency::text, follow_up_default_days::int
                          from public.organization_settings where organization_id = %L$$, :'org_a'),
  $$values ('America/Mexico_City'::text, 'es-MX'::text, 'MXN'::text, 3)$$, 'configuración por defecto de México');
select results_eq(format($$select p.code, s.status from public.organization_subscriptions s
                          join public.plans p on p.id = s.plan_id where s.organization_id = %L$$, :'org_a'),
  $$values ('free'::text, 'active'::text)$$, '1 suscripción free activa');
select results_eq(format($$select name, is_default from public.pipelines where organization_id = %L$$, :'org_a'),
  $$values ('Embudo de ventas'::text, true)$$, '1 embudo por defecto');
select results_eq(format($$select position, name, stage_type from public.pipeline_stages
                          where pipeline_id = %L order by position$$, :'pipeline_a'),
  $$values (0, 'Nuevo'::text, 'open'::text), (1, 'Contactado', 'open'), (2, 'Cotización enviada', 'open'),
           (3, 'Negociación', 'open'), (4, 'Ganado', 'won'), (5, 'Perdido', 'lost')$$,
  'embudo con las 6 etapas por defecto');
select is((select created_by from public.organizations where id = :'org_a'), :'owner_a'::uuid, 'created_by es el creador');

select pg_temp.login_as(:'outsider');
select throws_ok($$select public.create_organization(' A ')$$, '22023',
  'El nombre del negocio debe tener entre 2 y 120 caracteres.', 'nombre demasiado corto');
select throws_ok($$select public.create_organization(null)$$, '22023',
  'El nombre del negocio debe tener entre 2 y 120 caracteres.', 'nombre vacío');
select public.create_organization('  Taller Uno  ') as org_uno \gset
select is((select name from public.organizations where id = :'org_uno'),
  'Taller Uno', 'el nombre se guarda sin espacios sobrantes');

-- ── 37. Máximo 2 organizaciones como owner ──────────────────────────────────
select lives_ok($$select public.create_organization('Taller Dos')$$, 'outsider crea su segunda organización');
select throws_ok($$select public.create_organization('Taller Tres')$$, 'P0001',
  'Ya eres propietario de 2 negocios, el máximo permitido.', 'la tercera organización como owner falla');
-- Ser admin o member de otras organizaciones no cuenta: admin_a (admin de A) puede crear 2 propias.
select pg_temp.login_as(:'admin_a');
select lives_ok($$select public.create_organization('Negocio propio 1')$$, 'admin_a crea su primera organización propia');
select lives_ok($$select public.create_organization('Negocio propio 2')$$, 'admin_a crea su segunda organización propia');

-- ── 38. Límite de embudos del plan (1) ──────────────────────────────────────
select pg_temp.login_as(:'admin_a');
select throws_ok(format($$insert into public.pipelines (organization_id, name) values (%L, 'Segundo embudo')$$, :'org_a'),
  'P0001', 'Tu plan permite hasta 1 embudo.', 'admin_a no crea un segundo embudo');

-- ── Límite de miembros desde el trigger (3, incluido el owner) ──────────────
select pg_temp.logout();
select throws_ok(format($$insert into public.organization_members (organization_id, user_id, role) values (%L, %L, 'member')$$,
  :'org_a', :'outsider'), 'P0001', 'Tu plan permite hasta 3 miembros.', 'el cuarto miembro de la Org A falla');

-- ── 33. Integridad del embudo ───────────────────────────────────────────────
select pg_temp.login_as(:'admin_a');
select throws_ok(format($$delete from public.pipelines where id = %L$$, :'pipeline_a'),
  'P0001', 'No se puede eliminar el embudo principal.', 'no se borra el embudo por defecto');
select throws_ok(format($$delete from public.pipeline_stages where id = %L$$, :'stage_a_won'),
  'P0001', 'No se puede eliminar la etapa de ventas ganadas ni la de perdidas.', 'no se borra la etapa won');
select throws_ok(format($$delete from public.pipeline_stages where id = %L$$, :'stage_a_lost'),
  'P0001', 'No se puede eliminar la etapa de ventas ganadas ni la de perdidas.', 'no se borra la etapa lost');
select lives_ok(format($$delete from public.pipeline_stages where pipeline_id = %L and position in (1, 2, 3)$$, :'pipeline_a'),
  'admin_a borra etapas abiertas mientras quede al menos una');
select throws_ok(format($$delete from public.pipeline_stages where id = %L$$, :'stage_a_new'),
  'P0001', 'El embudo debe tener al menos una etapa abierta.', 'no se borra la última etapa abierta');
select is((select count(*)::int from public.pipeline_stages where pipeline_id = :'pipeline_a'), 3,
  'quedan Nuevo, Ganado y Perdido');

-- Un member no borra etapas.
select pg_temp.login_as(:'member_a');
delete from public.pipeline_stages where pipeline_id = :'pipeline_a';
select pg_temp.logout();
select is((select count(*)::int from public.pipeline_stages where pipeline_id = :'pipeline_a'), 3,
  'member_a no borra etapas');

-- Reordenar: la posición es única por embudo y se comprueba al final de cada sentencia.
select pg_temp.login_as(:'admin_a');
select lives_ok(format($$update public.pipeline_stages set position = case position when 0 then 4 when 4 then 0 else position end
                         where pipeline_id = %L$$, :'pipeline_a'), 'intercambiar posiciones en una sentencia no choca');
select throws_ok(format($$update public.pipeline_stages set position = 5 where id = %L$$, :'stage_a_new'),
  '23505', null, 'dos etapas no pueden tener la misma posición');
select throws_ok(format($$update public.pipeline_stages set name = 'Ganado' where id = %L$$, :'stage_a_new'),
  '23505', null, 'nombres de etapa únicos por embudo');
select throws_ok(format($$update public.pipeline_stages set color = 'verde' where id = %L$$, :'stage_a_new'),
  '23514', null, 'el color debe ser hexadecimal');

-- ── Usuarios nuevos ─────────────────────────────────────────────────────────
select pg_temp.logout();
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data)
values ('eeeeeeee-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'Nueva.Persona@Example.com', null,
        '{"full_name": "  Nueva Persona  "}');
select results_eq($$select email, full_name from public.profiles where id = 'eeeeeeee-0000-4000-8000-000000000001'$$,
  $$values ('Nueva.Persona@Example.com'::text, 'Nueva Persona'::text)$$, 'registrarse crea el perfil con nombre y correo');
update auth.users set email = 'cambiado@example.com' where id = 'eeeeeeee-0000-4000-8000-000000000001';
select is((select email from public.profiles where id = 'eeeeeeee-0000-4000-8000-000000000001'), 'cambiado@example.com',
  'cambiar el correo en Auth lo sincroniza en profiles');
insert into auth.users (id, aud, role, email, raw_user_meta_data)
values ('eeeeeeee-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'largo@example.com',
        json_build_object('full_name', repeat('x', 300)));
select is((select char_length(full_name) from public.profiles where id = 'eeeeeeee-0000-4000-8000-000000000002'), 120,
  'un nombre demasiado largo no impide registrarse (se recorta)');

select * from finish();
rollback;
