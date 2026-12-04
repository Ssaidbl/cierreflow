-- Liga pública de la cotización (Hackatón México 2026). docs/DATABASE.md §3.24, docs/SECURITY.md §4 "quote_links".
--   1. Privilegios: anon no ve nada; la API nunca lee el hash del token ni cambia el anticipo o la vigencia.
--   2. Crear con create_quote_link: token de 64 hex que solo se devuelve una vez; la base guarda su sha256.
--   3. Una liga abierta por oportunidad: generar otra cancela la anterior.
--   4. Validación: anticipo > 0 y ≤ valor; solo oportunidades abiertas de tu negocio.
--   5. Aislamiento entre negocios y sin sesión.
--   6. Cancelar: solo poner revoked_at, una vez; nunca se reabre.
--   7. La API no liga un cobro a una liga (payment_requests.quote_link_id lo pone el Worker).
begin;
\ir _fixtures.psql

select plan(37);

insert into public.contacts (organization_id, first_name, created_by) values
  (:'org_a', 'Ana', :'member_a'),
  (:'org_b', 'Carla', :'owner_b');
select id as contact_ana from public.contacts where first_name = 'Ana' \gset
select id as contact_carla from public.contacts where first_name = 'Carla' \gset

insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, created_by) values
  (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', 'Hojalatería A', 1000, :'member_a'),
  (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_won', 'Pintura ganada A', 500, :'member_a'),
  (:'org_b', :'contact_carla', :'pipeline_b', :'stage_b_new', 'Servicio B', 800, :'owner_b');
select id as lead_a from public.leads where title = 'Hojalatería A' \gset
select id as lead_a_won from public.leads where title = 'Pintura ganada A' \gset
select id as lead_b from public.leads where title = 'Servicio B' \gset

-- ── 1. Privilegios ──────────────────────────────────────────────────────────
select ok(not has_column_privilege('authenticated', 'public.quote_links', 'token_hash', 'SELECT')
          and not has_column_privilege('anon', 'public.quote_links', 'token_hash', 'SELECT'),
  '1.1 nadie lee el hash del token por la API');
select is(
  (select array_agg(column_name::text order by column_name) from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'quote_links'
     and grantee = 'authenticated' and privilege_type = 'UPDATE'),
  array['revoked_at'], '1.2 lo único que la API cambia de una liga es cancelarla');
select ok(not has_table_privilege('authenticated', 'public.quote_links', 'DELETE'),
  '1.3 las ligas no se borran por la API (quedan como historial)');
select ok(not has_any_column_privilege('anon', 'public.quote_links', 'SELECT'),
  '1.4 anon no tiene acceso a la tabla: la página pública pasa por el Worker');
select ok(has_function_privilege('authenticated', 'public.create_quote_link(uuid, numeric)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.create_quote_link(uuid, numeric)', 'EXECUTE'),
  '1.5 solo usuarios con sesión generan ligas');
select ok((select not prosecdef from pg_proc where proname = 'create_quote_link'),
  '1.6 create_quote_link es invoker: respeta la RLS de quien llama');
select ok(not has_column_privilege('authenticated', 'public.payment_requests', 'quote_link_id', 'INSERT')
          and not has_column_privilege('authenticated', 'public.payment_requests', 'quote_link_id', 'UPDATE'),
  '1.7 la API no liga un cobro a una liga');

-- ── 2. Crear ────────────────────────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select public.create_quote_link(:'lead_a', 300) as token_1 \gset
select pg_temp.logout();

select ok(:'token_1' ~ '^[0-9a-f]{64}$', '2.1 el token tiene 64 caracteres hexadecimales (256 bits)');
select results_eq(
  format($$select token_hash, deposit_amount, created_by, revoked_at,
                  expires_at between now() + interval '7 days' - interval '1 minute' and now() + interval '7 days'
           from public.quote_links where lead_id = %L$$, :'lead_a'),
  format($$values (encode(sha256(convert_to(%L, 'UTF8')), 'hex'), 300.00::numeric, %L::uuid, null::timestamptz, true)$$,
         :'token_1', :'member_a'),
  '2.2 se guarda el sha256 del token (no el token), el anticipo, el autor y 7 días de vigencia');
select is((select count(*)::int from public.quote_links where token_hash = :'token_1'), 0,
  '2.3 el token en claro no está en la base');

-- ── 3. Una liga abierta por oportunidad ─────────────────────────────────────
select pg_temp.login_as(:'admin_a');
select public.create_quote_link(:'lead_a', 400) as token_2 \gset
select pg_temp.logout();
select results_eq(
  format($$select deposit_amount, revoked_at is null, revoked_by from public.quote_links where lead_id = %L order by created_at, deposit_amount$$, :'lead_a'),
  format($$values (300.00::numeric, false, %L::uuid), (400.00::numeric, true, null::uuid)$$, :'admin_a'),
  '3.1 generar otra liga cancela la anterior (y registra quién)');
select isnt(:'token_1'::text, :'token_2'::text, '3.2 cada liga tiene su propio token');
select throws_ok(
  format($$insert into public.quote_links (organization_id, lead_id, token_hash, deposit_amount)
           values (%L, %L, repeat('a', 64), 10)$$, :'org_a', :'lead_a'),
  '23505', null, '3.3 no puede haber dos ligas abiertas para la misma oportunidad');

-- ── 4. Validación ───────────────────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select throws_ok(format($$select public.create_quote_link(%L, 1000.01)$$, :'lead_a'),
  'P0001', 'El anticipo no puede ser mayor que el valor de la oportunidad.', '4.1 anticipo mayor que el valor');
select throws_ok(format($$select public.create_quote_link(%L, 0)$$, :'lead_a'),
  '22023', 'Escribe un anticipo mayor que cero.', '4.2 anticipo de cero');
select throws_ok(format($$select public.create_quote_link(%L, null)$$, :'lead_a'),
  '22023', 'Escribe un anticipo mayor que cero.', '4.3 anticipo vacío');
select throws_ok(format($$select public.create_quote_link(%L, 100)$$, :'lead_a_won'),
  'P0001', 'Solo se puede compartir la cotización de una oportunidad abierta.', '4.4 oportunidad ya cerrada');
select throws_ok(format($$select public.create_quote_link(%L, 100)$$, :'lead_b'),
  '42501', 'No encontramos esa oportunidad.', '4.5 oportunidad de otro negocio: mismo mensaje que una inexistente');
select throws_ok($$select public.create_quote_link(gen_random_uuid(), 100)$$,
  '42501', 'No encontramos esa oportunidad.', '4.6 oportunidad inexistente');
select throws_ok(
  format($$insert into public.quote_links (organization_id, lead_id, token_hash, deposit_amount)
           values (%L, %L, 'corto', 10)$$, :'org_a', :'lead_a'),
  '23514', null, '4.7 el hash tiene que ser un sha256 en hexadecimal');
select pg_temp.logout();

-- ── 5. Aislamiento ──────────────────────────────────────────────────────────
select pg_temp.login_as(:'owner_b');
select is((select count(*)::int from public.quote_links), 0, '5.1 owner_b no ve las ligas de la Org A');
select throws_ok(
  format($$insert into public.quote_links (organization_id, lead_id, token_hash, deposit_amount)
           values (%L, %L, repeat('b', 64), 10)$$, :'org_a', :'lead_a'),
  '42501', null, '5.2 ni crea ligas en la Org A');
update public.quote_links set revoked_at = now() where lead_id = :'lead_a';
select pg_temp.login_as(:'outsider');
select is((select count(*)::int from public.quote_links), 0, '5.3 alguien sin negocio no ve nada');
select throws_ok(format($$select public.create_quote_link(%L, 100)$$, :'lead_a'),
  '42501', 'No encontramos esa oportunidad.', '5.4 ni genera ligas');
select pg_temp.login_anon();
select throws_ok('select id from public.quote_links', '42501', null, '5.5 anon no tiene acceso');
select throws_ok(format($$select public.create_quote_link(%L, 100)$$, :'lead_a'),
  '42501', null, '5.6 anon no genera ligas');
select pg_temp.logout();
select is((select count(*)::int from public.quote_links where lead_id = :'lead_a' and revoked_at is null), 1,
  '5.7 el update de owner_b no canceló la liga ajena');

select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.quote_links), 2, '5.8 member_a ve las ligas de su negocio');
select throws_ok('select token_hash from public.quote_links', '42501', null, '5.9 pero no el hash del token');

-- ── 6. Cancelar ─────────────────────────────────────────────────────────────
select throws_ok(format($$update public.quote_links set deposit_amount = 1 where lead_id = %L$$, :'lead_a'),
  '42501', null, '6.1 no se cambia el anticipo de una liga');
select throws_ok(format($$update public.quote_links set expires_at = now() + interval '1 year' where lead_id = %L$$, :'lead_a'),
  '42501', null, '6.2 ni se alarga su vigencia');
select lives_ok(format($$update public.quote_links set revoked_at = now() where lead_id = %L and revoked_at is null$$, :'lead_a'),
  '6.3 quien es del negocio cancela la liga');
select is((select revoked_by from public.quote_links where lead_id = :'lead_a' and deposit_amount = 400), :'member_a'::uuid,
  '6.4 la base anota quién la canceló');
select throws_ok(format($$update public.quote_links set revoked_at = null where lead_id = %L$$, :'lead_a'),
  'P0001', 'Una liga cancelada no se puede volver a activar.', '6.5 una liga cancelada no se reabre');
select throws_ok(format($$update public.quote_links set revoked_at = now() + interval '1 day' where lead_id = %L and deposit_amount = 300$$, :'lead_a'),
  'P0001', 'Una liga cancelada no se puede volver a activar.', '6.6 ni se cambia la fecha de cancelación');
select pg_temp.logout();

-- ── 7. Borrado definitivo de la oportunidad (purga de la papelera) ──────────
insert into public.payment_requests (organization_id, lead_id, method, amount, quote_link_id, created_by)
select organization_id, lead_id, 'qr', 10, id, null from public.quote_links where lead_id = :'lead_a' and deposit_amount = 400;
select lives_ok(format($$delete from public.leads where id = %L$$, :'lead_a'),
  '7.1 borrar la oportunidad borra sus ligas y los cobros pedidos desde ellas');
select is((select count(*)::int from public.quote_links where lead_id = :'lead_a'), 0, '7.2 no quedan ligas sueltas');

select * from finish();
rollback;
