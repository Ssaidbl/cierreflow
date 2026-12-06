-- Saldo del trabajo (tarea 1 del hackatón). Decisiones del dueño (2026-12-05): el saldo se cobra sin IVA (sobre el
-- valor de la oportunidad, como el anticipo), solo completo (no en partes) y, al quedar pagado todo, la oportunidad
-- pasa sola a la etapa Ganado (`won`).
--   1. El tipo de cobro (anticipo o saldo) no lo elige el navegador.
--   2. El saldo solo existe después de un pago, y su monto es exactamente lo que falta.
--   3. Al pagarse el saldo, la oportunidad queda ganada; un anticipo parcial no.
begin;
\ir _fixtures.psql

select plan(17);

insert into public.contacts (organization_id, first_name, created_by) values (:'org_a', 'Ana', :'member_a');
select id as contact_ana from public.contacts where first_name = 'Ana' \gset

select pg_temp.login_as(:'owner_a');
select public.add_pipeline_stage(:'pipeline_a', 'Autorizado') as stage_a_authorized \gset
select pg_temp.logout();

insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, created_by) values
  (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', 'Hojalatería', 1000, :'member_a'),
  (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', 'Pago completo', 300, :'member_a');
select id as lead_a from public.leads where title = 'Hojalatería' \gset
select id as lead_full from public.leads where title = 'Pago completo' \gset

create function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  perform set_config('role', 'service_role', true);
end $$;
grant execute on function pg_temp.as_service() to anon, authenticated, service_role;
grant execute on function pg_temp.logout() to service_role;

-- Lo que hace el Worker: crea la solicitud, la envía (pending) y después llega el aviso firmado.
create function pg_temp.charge(p_lead uuid, p_kind text, p_amount numeric, p_tx text) returns text
language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.payment_requests (organization_id, lead_id, method, amount, kind)
  select organization_id, id, 'qr', p_amount, p_kind from public.leads where id = p_lead
  returning id into v_id;
  update public.payment_requests set status = 'pending', sent_at = now(), provider_reference = p_tx
  where id = v_id;
  return public.apply_pey_payment('evt-' || p_tx, 'codi.qr.payment_received',
    (select organization_id from public.leads where id = p_lead), v_id, p_tx, p_amount, now(), null);
end $$;
grant execute on function pg_temp.charge(uuid, text, numeric, text) to service_role;

-- ── 1. El navegador no elige el tipo ────────────────────────────────────────
select is((select column_default from information_schema.columns
           where table_schema = 'public' and table_name = 'payment_requests' and column_name = 'kind'),
  '''deposit''::text', '1.1 una solicitud es un anticipo si nadie dice otra cosa');
select ok(not has_column_privilege('authenticated', 'public.payment_requests', 'kind', 'INSERT')
          and not has_column_privilege('authenticated', 'public.payment_requests', 'kind', 'UPDATE'),
  '1.2 la API no escribe el tipo de cobro');
select throws_ok(format($$insert into public.payment_requests (organization_id, lead_id, method, amount, kind)
                          values (%L, %L, 'qr', 10, 'otro')$$, :'org_a', :'lead_a'),
  '23514', null, '1.3 solo hay anticipos y saldos');

-- ── 2. El saldo, después de un pago y por lo que falta ──────────────────────
select pg_temp.as_service();
select throws_ok(format($$insert into public.payment_requests (organization_id, lead_id, method, amount, kind)
                          values (%L, %L, 'qr', 1000, 'balance')$$, :'org_a', :'lead_a'),
  'P0001', 'El saldo se cobra después del anticipo.', '2.1 sin anticipo pagado no hay saldo');
select is(pg_temp.charge(:'lead_a', 'deposit', 250, 'TX-DEP'), 'applied', '2.2 se paga el anticipo');
select throws_ok(format($$insert into public.payment_requests (organization_id, lead_id, method, amount, kind)
                          values (%L, %L, 'qr', 700, 'balance')$$, :'org_a', :'lead_a'),
  'P0001', 'El saldo debe ser exactamente lo que falta por pagar.', '2.3 no se cobra una parte del saldo');
select pg_temp.logout();
select pg_temp.login_as(:'member_a');
select throws_ok(format($$update public.payment_requests set kind = 'balance' where lead_id = %L$$, :'lead_a'),
  '42501', null, '2.4 nadie convierte un anticipo en saldo desde la API');
select pg_temp.logout();

select is((select stage_id from public.leads where id = :'lead_a'), :'stage_a_authorized'::uuid,
  '2.5 con el anticipo, la oportunidad está en «Autorizado»');
select is((select status from public.leads where id = :'lead_a'), 'open', '2.6 y sigue abierta');

-- Un saldo enviado que vence sin pagarse aparece en «Cobros sin pagar» del Inicio, aunque ya hubo un anticipo.
select pg_temp.as_service();
insert into public.payment_requests (organization_id, lead_id, method, amount, kind, status, sent_at, expires_at, created_at)
values (:'org_a', :'lead_a', 'qr', 750, 'balance', 'expired', now() - interval '20 minutes', now() - interval '10 minutes',
        now() + interval '1 second');
select pg_temp.logout();
select pg_temp.login_as(:'member_a');
select results_eq(format($$select lead_title, amount, status from public.unpaid_charges(%L)$$, :'org_a'),
  $$values ('Hojalatería'::text, 750::numeric, 'expired'::text)$$, '2.7 el saldo vencido aparece como cobro sin pagar');
select pg_temp.logout();

-- ── 3. Pagar el saldo cierra la venta ───────────────────────────────────────
select pg_temp.as_service();
select is(pg_temp.charge(:'lead_a', 'balance', 750, 'TX-BAL'), 'applied', '3.1 se paga el saldo exacto');
select pg_temp.logout();
select is((select stage_id from public.leads where id = :'lead_a'), :'stage_a_won'::uuid,
  '3.2 la oportunidad pasa sola a Ganado');
select is((select status from public.leads where id = :'lead_a'), 'won', '3.3 y cuenta como venta registrada');
select is((select array_agg(body order by occurred_at, body) from public.activities
           where lead_id = :'lead_a' and type = 'payment'),
  array['Anticipo recibido con CoDi.', 'Saldo recibido con CoDi.'], '3.4 el historial distingue anticipo y saldo');

select pg_temp.as_service();
select throws_ok(format($$insert into public.payment_requests (organization_id, lead_id, method, amount, kind)
                          values (%L, %L, 'qr', 1, 'balance')$$, :'org_a', :'lead_a'),
  'P0001', null, '3.5 un trabajo pagado ya no tiene saldo que cobrar');
-- Un anticipo por el valor completo también deja el trabajo pagado.
select is(pg_temp.charge(:'lead_full', 'deposit', 300, 'TX-FULL'), 'applied', '3.6 se paga todo como anticipo');
select pg_temp.logout();
select is((select status from public.leads where id = :'lead_full'), 'won',
  '3.7 si con el anticipo quedó pagado todo, también pasa a Ganado');

select * from finish();
rollback;
