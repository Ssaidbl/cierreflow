-- Oportunidades (leads) y su historial. Sesión 5.
-- docs/SECURITY.md §4 "contacts y leads", §6 pruebas 9, 12–15, 17–19, 30 y 34; docs/DATABASE.md §3.10 y §3.11.
--   1. Aislamiento entre organizaciones (A/B, outsider, anon).
--   2. Integridad: etapa del embudo de la misma organización, contacto y responsable de la misma organización.
--   3. Validación: valor numeric >= 0, servicio, motivo de pérdida.
--   4. Permisos por rol: todos crean y editan; solo Owner y Admin borran (lógico), ven la papelera y restauran.
--   5. Cambios de etapa: status y closed_at los pone la base; cada cambio crea UNA actividad stage_change.
--   6. Actividades de la oportunidad y fecha real (occurred_at, sin fechas futuras).
--   7. Un contacto con oportunidades activas no se puede mandar a la papelera.
--   8. Límite de oportunidades activas del plan: al crear, restaurar y reabrir.
--   9. Bitácora y eventos de uso.
begin;
\ir _fixtures.psql

select plan(119);

select id as stage_a_contacted from public.pipeline_stages where pipeline_id = :'pipeline_a' and position = 1 \gset

create function pg_temp.lead_id(p_title text) returns uuid language sql as $$
  select id from public.leads where title = p_title
$$;
grant execute on function pg_temp.lead_id(text) to authenticated;

-- Contactos de cada negocio.
insert into public.contacts (organization_id, first_name, created_by) values
  (:'org_a', 'Ana', :'member_a'),
  (:'org_a', 'Beto', :'admin_a'),
  (:'org_b', 'Carla', :'owner_b');
select id as contact_ana from public.contacts where first_name = 'Ana' \gset
select id as contact_beto from public.contacts where first_name = 'Beto' \gset
select id as contact_carla from public.contacts where first_name = 'Carla' \gset

-- ── Preparación: cada quien crea oportunidades en su negocio ────────────────
select pg_temp.login_as(:'member_a');
select lives_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, owner_id, next_follow_up_at)
                         values (%L, %L, %L, %L, 'Afinación mayor', 12500.50, %L, now() - interval '1 day')$$,
                       :'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', :'member_a'),
  'member_a crea una oportunidad en su negocio');
select pg_temp.login_as(:'owner_b');
select lives_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                         values (%L, %L, %L, %L, 'Servicio de B')$$, :'org_b', :'contact_carla', :'pipeline_b', :'stage_b_new'),
  'owner_b crea una oportunidad en su negocio');
select pg_temp.logout();

select id as lead_ana from public.leads where title = 'Afinación mayor' \gset
select id as lead_b from public.leads where title = 'Servicio de B' \gset

select results_eq(format($$select created_by, status, closed_at, value, stage_changed_at is not null, deleted_at
                           from public.leads where id = %L$$, :'lead_ana'),
  format($$values (%L::uuid, 'open'::text, null::timestamptz, 12500.50::numeric, true, null::timestamptz)$$, :'member_a'),
  'created_by, status, closed_at y stage_changed_at los pone la base; el valor se guarda exacto');
select is((select value from public.leads where id = :'lead_b'), 0::numeric, 'el valor estimado es 0 si no se captura');

-- ── 1. Aislamiento ──────────────────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.leads where organization_id = :'org_b'), 0, 'prueba 9: member_a ve 0 oportunidades de la Org B');
select is((select count(*)::int from public.leads), 1, 'member_a ve solo las oportunidades de su negocio');
select is((select count(*)::int from public.lead_list where organization_id = :'org_b'), 0, 'la vista lead_list tampoco muestra las de la Org B');
select pg_temp.login_as(:'owner_b');
select is((select array_agg(title)::text from public.leads), '{"Servicio de B"}', 'owner_b ve solo las de la Org B');
select pg_temp.login_as(:'outsider');
select is((select count(*)::int from public.leads), 0, 'outsider ve 0 oportunidades');
select is((select count(*)::int from public.lead_list), 0, 'outsider ve 0 filas en lead_list');
select pg_temp.login_anon();
select throws_ok('select * from public.leads', '42501', null, 'anon no tiene acceso a leads');
select throws_ok('select * from public.lead_list', '42501', null, 'anon no tiene acceso a lead_list');

-- Prueba 12: insertar en otra organización.
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, 'Intrusa')$$, :'org_b', :'contact_carla', :'pipeline_b', :'stage_b_new'),
  '42501', null, 'prueba 12: member_a no crea oportunidades en la Org B');
select pg_temp.login_as(:'outsider');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, 'Intrusa')$$, :'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new'),
  '42501', null, 'outsider no crea oportunidades en la Org A');

-- Prueba 13: actualizar o borrar filas de otra organización no afecta nada.
select pg_temp.login_as(:'member_a');
update public.leads set title = 'Hackeada', stage_id = :'stage_a_won' where id = :'lead_b';
select pg_temp.login_as(:'admin_a');
update public.leads set deleted_at = now() where id = :'lead_b';
select pg_temp.logout();
select results_eq(format($$select title, stage_id, deleted_at from public.leads where id = %L$$, :'lead_b'),
  format($$values ('Servicio de B'::text, %L::uuid, null::timestamptz)$$, :'stage_b_new'),
  'prueba 13: la oportunidad de B no cambió ni se borró');

-- Prueba 14 y columnas protegidas.
select pg_temp.login_as(:'member_a');
select throws_ok(format($$update public.leads set organization_id = %L where id = %L$$, :'org_b', :'lead_ana'),
  '42501', null, 'prueba 14: member_a no cambia el organization_id');
select throws_ok(format($$update public.leads set pipeline_id = %L where id = %L$$, :'pipeline_b', :'lead_ana'),
  '42501', null, 'pipeline_id no se cambia');
select throws_ok(format($$update public.leads set status = 'won' where id = %L$$, :'lead_ana'),
  '42501', null, 'status no se escribe a mano (lo calcula la base desde la etapa)');
select throws_ok(format($$update public.leads set closed_at = now() where id = %L$$, :'lead_ana'),
  '42501', null, 'closed_at no se escribe a mano');
select throws_ok(format($$update public.leads set created_by = %L where id = %L$$, :'admin_a', :'lead_ana'),
  '42501', null, 'created_by no se cambia');
select throws_ok(format($$update public.leads set deleted_by = %L where id = %L$$, :'admin_a', :'lead_ana'),
  '42501', null, 'deleted_by no se escribe a mano');
-- Prueba 17.
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, created_by)
                          values (%L, %L, %L, %L, 'Suplantada', %L)$$, :'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', :'admin_a'),
  '42501', null, 'prueba 17: no se inserta con created_by de otra persona');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, deleted_at)
                          values (%L, %L, %L, %L, 'Ya borrada', now())$$, :'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new'),
  '42501', null, 'no se crea una oportunidad ya borrada');
select pg_temp.logout();
select throws_ok(format($$update public.leads set organization_id = %L where id = %L$$, :'org_b', :'lead_ana'),
  '42501', null, 'prueba 14: ni el servidor cambia organization_id (trigger)');

-- ── 2. Integridad entre organizaciones (prueba 15) ──────────────────────────
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, 'Etapa ajena')$$, :'org_a', :'contact_ana', :'pipeline_a', :'stage_b_new'),
  '23503', null, 'prueba 15: la etapa debe ser del embudo de la oportunidad');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, 'Embudo ajeno')$$, :'org_a', :'contact_ana', :'pipeline_b', :'stage_b_new'),
  '23503', null, 'prueba 15: el embudo debe ser de la misma organización');
select throws_ok(format($$update public.leads set stage_id = %L where id = %L$$, :'stage_b_new', :'lead_ana'),
  '23503', null, 'prueba 15: tampoco al mover de etapa');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, 'Contacto ajeno')$$, :'org_a', :'contact_carla', :'pipeline_a', :'stage_a_new'),
  'P0001', 'El contacto elegido no existe o está en la papelera.', 'prueba 15: member_a no usa un contacto de la Org B');
select throws_ok(format($$update public.leads set contact_id = %L where id = %L$$, :'contact_carla', :'lead_ana'),
  'P0001', 'El contacto elegido no existe o está en la papelera.', 'ni al editar');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, owner_id)
                          values (%L, %L, %L, %L, 'Responsable ajeno', %L)$$, :'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', :'owner_b'),
  '23503', null, 'prueba 15: el responsable debe ser miembro de la misma organización');
select throws_ok(format($$update public.leads set owner_id = %L where id = %L$$, :'outsider', :'lead_ana'),
  '23503', null, 'ni al editar (ni alguien sin negocio)');
select pg_temp.logout();
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, 'Contacto ajeno')$$, :'org_a', :'contact_carla', :'pipeline_a', :'stage_a_new'),
  '23503', null, 'prueba 15: aun sin RLS, la FK compuesta impide un contacto de otra organización');

-- ── 3. Validación ───────────────────────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value)
                          values (%L, %L, %L, %L, 'Negativa', -1)$$, :'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new'),
  '23514', null, 'el valor estimado no puede ser negativo');
select throws_ok(format($$update public.leads set value = -0.01 where id = %L$$, :'lead_ana'),
  '23514', null, 'ni al editar');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, '   ')$$, :'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new'),
  '23514', null, 'el servicio de interés es obligatorio');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, %L)$$, :'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new', repeat('x', 151)),
  '23514', null, 'el servicio de interés tiene hasta 150 caracteres');
select throws_ok(format($$update public.leads set lost_reason = 'No aplica' where id = %L$$, :'lead_ana'),
  '23514', null, 'una oportunidad que no está perdida no lleva motivo de pérdida');
select is(pg_typeof((select value from public.leads where id = :'lead_ana'))::text, 'numeric', 'value es numeric');

-- ── 4. Permisos por rol ─────────────────────────────────────────────────────
select pg_temp.login_as(:'admin_a');
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
values (:'org_a', :'contact_beto', :'pipeline_a', :'stage_a_new', 'Frenos');
select id as lead_beto from public.leads where title = 'Frenos' \gset
select pg_temp.login_as(:'member_a');
select lives_ok(format($$update public.leads set title = 'Frenos y balatas', value = 3200, next_follow_up_at = now() + interval '2 days' where id = %L$$, :'lead_beto'),
  'member_a edita una oportunidad creada por admin_a');
select throws_ok(format($$update public.leads set deleted_at = now() where id = %L$$, :'lead_ana'),
  '42501', null, 'prueba 18: member_a no borra (lógicamente) una oportunidad');
select throws_ok(format($$delete from public.leads where id = %L$$, :'lead_ana'),
  '42501', null, 'prueba 19: member_a no borra físicamente');
select pg_temp.login_as(:'owner_a');
select throws_ok(format($$delete from public.leads where id = %L$$, :'lead_ana'),
  '42501', null, 'prueba 19: owner_a tampoco borra físicamente');

select pg_temp.login_as(:'admin_a');
select lives_ok(format($$update public.leads set deleted_at = '2000-01-01' where id = %L$$, :'lead_beto'),
  'prueba 18: admin_a manda una oportunidad a la papelera');
select pg_temp.logout();
select results_eq(format($$select deleted_by, deleted_at > now() - interval '1 minute' from public.leads where id = %L$$, :'lead_beto'),
  format($$values (%L::uuid, true)$$, :'admin_a'), 'deleted_by = quien borró y deleted_at = ahora');
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.leads where id = :'lead_beto'), 0, 'prueba 18: member_a no ve oportunidades borradas');
select is((select count(*)::int from public.lead_list where id = :'lead_beto'), 0, 'ni en lead_list');
update public.leads set deleted_at = null where id = :'lead_beto';
update public.leads set title = 'Editada' where id = :'lead_beto';
select pg_temp.login_as(:'admin_a');
select is((select count(*)::int from public.leads where deleted_at is not null), 1, 'admin_a ve la papelera');
select pg_temp.login_as(:'owner_a');
select is((select title from public.leads where deleted_at is not null), 'Frenos y balatas', 'owner_a ve la papelera y member_a no editó ni restauró');
select lives_ok(format($$update public.leads set deleted_at = null where id = %L$$, :'lead_beto'), 'owner_a restaura');
select pg_temp.logout();
select results_eq(format($$select deleted_at, deleted_by from public.leads where id = %L$$, :'lead_beto'),
  $$values (null::timestamptz, null::uuid)$$, 'al restaurar se limpian deleted_at y deleted_by');

-- ── 5. Cambios de etapa (prueba 30) ─────────────────────────────────────────
select pg_temp.login_as(:'member_a');
select lives_ok(format($$update public.leads set title = 'Afinación mayor' where id = %L$$, :'lead_ana'),
  'editar sin cambiar de etapa');
select lives_ok(format($$update public.leads set stage_id = %L where id = %L$$, :'stage_a_new', :'lead_ana'),
  'poner la misma etapa');
select pg_temp.logout();
select is((select count(*)::int from public.activities where lead_id = :'lead_ana'), 0,
  'editar o repetir la etapa no crea actividades');

select pg_temp.login_as(:'member_a');
select lives_ok(format($$update public.leads set stage_id = %L where id = %L$$, :'stage_a_contacted', :'lead_ana'),
  'member_a mueve la oportunidad a Contactado');
select pg_temp.logout();
select is((select count(*)::int from public.activities where lead_id = :'lead_ana' and type = 'stage_change'), 1,
  'prueba 30: mover de etapa genera exactamente una actividad stage_change');
select results_eq(format($$select created_by, metadata ->> 'from_stage_name', metadata ->> 'to_stage_name', contact_id
                           from public.activities where lead_id = %L$$, :'lead_ana'),
  format($$values (%L::uuid, 'Nuevo'::text, 'Contactado'::text, null::uuid)$$, :'member_a'),
  'la actividad registra quién movió, de qué etapa y a cuál');
select results_eq(format($$select status, closed_at, stage_changed_at > now() - interval '1 minute' from public.leads where id = %L$$, :'lead_ana'),
  $$values ('open'::text, null::timestamptz, true)$$, 'en una etapa abierta sigue activa y sin closed_at');

select pg_temp.login_as(:'member_a');
select lives_ok(format($$update public.leads set stage_id = %L where id = %L$$, :'stage_a_won', :'lead_ana'),
  'member_a la marca como ganada');
select pg_temp.logout();
select results_eq(format($$select status, closed_at is not null from public.leads where id = %L$$, :'lead_ana'),
  $$values ('won'::text, true)$$, 'al pasar a una etapa won se guarda closed_at');

select pg_temp.login_as(:'member_a');
select lives_ok(format($$update public.leads set stage_id = %L, lost_reason = '  Le pareció caro  ' where id = %L$$, :'stage_a_lost', :'lead_ana'),
  'member_a la marca como perdida con motivo');
select pg_temp.logout();
select results_eq(format($$select status, closed_at is not null, lost_reason from public.leads where id = %L$$, :'lead_ana'),
  $$values ('lost'::text, true, 'Le pareció caro'::text)$$, 'al pasar a lost se guarda closed_at y el motivo (sin espacios de más)');
select is((select body from public.activities where lead_id = :'lead_ana' and metadata ->> 'to_stage_type' = 'lost'),
  'Le pareció caro', 'la actividad del cambio a perdida guarda el motivo');

select pg_temp.login_as(:'member_a');
select lives_ok(format($$update public.leads set stage_id = %L where id = %L$$, :'stage_a_new', :'lead_ana'),
  'member_a la reabre');
select pg_temp.logout();
select results_eq(format($$select status, closed_at, lost_reason from public.leads where id = %L$$, :'lead_ana'),
  $$values ('open'::text, null::timestamptz, null::text)$$, 'al reabrir se limpian closed_at y el motivo de pérdida');
select is((select count(*)::int from public.activities where lead_id = :'lead_ana' and type = 'stage_change'), 4,
  'cuatro cambios de etapa = cuatro actividades');

select pg_temp.login_as(:'member_a');
select lives_ok(format($$update public.leads set stage_id = %L where id = %L$$, :'stage_a_lost', :'lead_ana'),
  'el motivo de pérdida es opcional');
select pg_temp.logout();
select results_eq(format($$select status, lost_reason from public.leads where id = %L$$, :'lead_ana'),
  $$values ('lost'::text, null::text)$$, 'perdida sin motivo');
select pg_temp.login_as(:'member_a');
update public.leads set stage_id = :'stage_a_new' where id = :'lead_ana';

-- Crear directo en una etapa cerrada también guarda closed_at.
select lives_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value)
                         values (%L, %L, %L, %L, 'Venta de mostrador', 900)$$, :'org_a', :'contact_beto', :'pipeline_a', :'stage_a_won'),
  'se puede registrar una venta ya ganada');
select pg_temp.logout();
select results_eq($$select status, closed_at is not null from public.leads where title = 'Venta de mostrador'$$,
  $$values ('won'::text, true)$$, 'una oportunidad creada en Ganado queda cerrada');

-- La actividad stage_change no se crea, edita ni borra a mano.
select pg_temp.login_as(:'member_a');
select throws_ok(format($$insert into public.activities (organization_id, lead_id, type, body) values (%L, %L, 'stage_change', 'Falsa')$$, :'org_a', :'lead_ana'),
  '42501', null, 'prueba 30: stage_change no se crea a mano');
update public.activities set body = 'Editada' where lead_id = :'lead_ana' and type = 'stage_change';
delete from public.activities where lead_id = :'lead_ana' and type = 'stage_change';
select pg_temp.login_as(:'owner_a');
update public.activities set body = 'Editada' where lead_id = :'lead_ana' and type = 'stage_change';
delete from public.activities where lead_id = :'lead_ana' and type = 'stage_change';
select pg_temp.logout();
select results_eq(format($$select count(*)::int, count(*) filter (where body = 'Editada')::int from public.activities where lead_id = %L and type = 'stage_change'$$, :'lead_ana'),
  $$values (6, 0)$$, 'prueba 30: ni quien la movió ni el owner editan o borran un stage_change');

-- ── 6. Actividades de la oportunidad y fecha real ───────────────────────────
select pg_temp.login_as(:'member_a');
select lives_ok(format($$insert into public.activities (organization_id, lead_id, type, body, occurred_at)
                         values (%L, %L, 'call', 'Llamó para preguntar precio', now() - interval '1 day')$$, :'org_a', :'lead_ana'),
  'member_a registra una llamada de ayer en la oportunidad');
select ok((select occurred_at < now() - interval '23 hours' from public.activities where body = 'Llamó para preguntar precio'),
  'se guarda la fecha real de la actividad');
select throws_ok(format($$insert into public.activities (organization_id, lead_id, type, body, occurred_at)
                          values (%L, %L, 'note', 'Del futuro', now() + interval '1 day')$$, :'org_a', :'lead_ana'),
  'P0001', 'La fecha de la actividad no puede estar en el futuro.', 'no se aceptan fechas futuras');
select throws_ok(format($$update public.activities set occurred_at = now() + interval '2 hours' where body = 'Llamó para preguntar precio'$$),
  'P0001', 'La fecha de la actividad no puede estar en el futuro.', 'ni al editar');
select throws_ok(format($$insert into public.activities (organization_id, lead_id, type, body, occurred_at)
                          values (%L, %L, 'note', 'Muy vieja', '1999-12-31')$$, :'org_a', :'lead_ana'),
  '23514', null, 'tampoco fechas antes del 2000 (error de captura)');
select lives_ok(format($$update public.activities set occurred_at = now() - interval '3 days' where body = 'Llamó para preguntar precio'$$),
  'el autor corrige la fecha a una pasada');
select throws_ok(format($$insert into public.activities (organization_id, contact_id, lead_id, type, body) values (%L, %L, %L, 'note', 'Doble')$$,
                        :'org_a', :'contact_ana', :'lead_ana'),
  '23514', null, 'una actividad es de un contacto o de una oportunidad, no de ambos');
select throws_ok(format($$insert into public.activities (organization_id, type, body) values (%L, 'note', 'Huérfana')$$, :'org_a'),
  '23514', null, 'ni de ninguno');
select throws_ok(format($$insert into public.activities (organization_id, lead_id, type, body) values (%L, %L, 'note', 'x')$$, :'org_a', :'lead_b'),
  '42501', null, 'member_a no cuelga una actividad de A en una oportunidad de B');
select throws_ok(format($$update public.activities set lead_id = %L where body = 'Llamó para preguntar precio'$$, :'lead_beto'),
  '42501', null, 'una actividad no se mueve a otra oportunidad');
select pg_temp.logout();
select throws_ok(format($$insert into public.activities (organization_id, lead_id, type, body) values (%L, %L, 'note', 'x')$$, :'org_a', :'lead_b'),
  '23503', null, 'prueba 15: la FK compuesta impide que una actividad de A apunte a una oportunidad de B');
select pg_temp.login_as(:'owner_b');
select is((select count(*)::int from public.activities where lead_id = :'lead_ana'), 0, 'owner_b no ve el historial de A');

-- Oportunidad en la papelera: member_a no ve su historial ni agrega; admin_a sí lo ve.
select pg_temp.login_as(:'admin_a');
update public.leads set deleted_at = now() where id = :'lead_beto';
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
values (:'org_a', :'contact_beto', :'pipeline_a', :'stage_a_new', 'Temporal');
update public.leads set stage_id = :'stage_a_contacted' where title = 'Temporal';
update public.leads set deleted_at = now() where title = 'Temporal';
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.activities where lead_id = pg_temp.lead_id('Temporal')), 0,
  'member_a no ve el historial de una oportunidad en la papelera');
select throws_ok(format($$insert into public.activities (organization_id, lead_id, type, body) values (%L, %L, 'note', 'x')$$, :'org_a', :'lead_beto'),
  '42501', null, 'member_a no agrega notas a una oportunidad en la papelera');
select pg_temp.login_as(:'admin_a');
select is((select count(*)::int from public.activities where lead_id = pg_temp.lead_id('Temporal')), 1,
  'admin_a sí ve el historial de la oportunidad en la papelera');

-- ── 7. Contacto con oportunidades activas (prueba 34) ───────────────────────
-- Ana tiene una oportunidad abierta ("Afinación mayor"); Beto solo tiene una ganada y dos en la papelera.
select pg_temp.login_as(:'admin_a');
select throws_ok(format($$update public.contacts set deleted_at = now() where id = %L$$, :'contact_ana'),
  'P0001', 'Este contacto tiene 1 oportunidad abierta. Ciérrala (como ganada o perdida) o elimínala antes de eliminar el contacto.',
  'prueba 34: admin_a no manda a la papelera un contacto con oportunidades activas, y el error explica por qué');
select pg_temp.login_as(:'member_a');
insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
values (:'org_a', :'contact_ana', :'pipeline_a', :'stage_a_contacted', 'Segunda de Ana');
select pg_temp.login_as(:'owner_a');
select throws_ok(format($$update public.contacts set deleted_at = now() where id = %L$$, :'contact_ana'),
  'P0001', 'Este contacto tiene 2 oportunidades abiertas. Ciérralas (como ganadas o perdidas) o elimínalas antes de eliminar el contacto.',
  'prueba 34: el mensaje dice cuántas tiene');
select pg_temp.login_as(:'member_a');
select throws_ok(format($$update public.contacts set deleted_at = now() where id = %L$$, :'contact_ana'),
  '42501', null, 'a un member se le niega por su rol, no por las oportunidades');
select pg_temp.login_as(:'admin_a');
select lives_ok(format($$update public.contacts set deleted_at = now() where id = %L$$, :'contact_beto'),
  'prueba 34: con todas sus oportunidades ganadas, perdidas o borradas sí se puede');
select throws_ok(format($$update public.leads set deleted_at = null where id = %L$$, :'lead_beto'),
  'P0001', 'El contacto elegido no existe o está en la papelera.', 'no se restaura una oportunidad abierta de un contacto en la papelera');
select throws_ok(format($$update public.leads set stage_id = %L where title = 'Venta de mostrador'$$, :'stage_a_new'),
  'P0001', 'El contacto elegido no existe o está en la papelera.', 'ni se reabre');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, 'Nueva de Beto')$$, :'org_a', :'contact_beto', :'pipeline_a', :'stage_a_new'),
  'P0001', 'El contacto elegido no existe o está en la papelera.', 'ni se crea una nueva para ese contacto');
select lives_ok(format($$update public.leads set title = 'Venta de mostrador (cerrada)' where title = 'Venta de mostrador'$$),
  'una oportunidad cerrada de un contacto en la papelera sí se puede editar');
update public.contacts set deleted_at = null where id = :'contact_beto';

-- ── 8. Límite de oportunidades activas del plan ─────────────────────────────
select pg_temp.logout();
update public.plans set max_active_leads = (
  select count(*) from public.leads where organization_id = :'org_a' and deleted_at is null and status = 'open'
) + 1 where code = 'free';
select pg_temp.login_as(:'member_a');
select lives_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                         values (%L, %L, %L, %L, 'La última que cabe')$$, :'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new'),
  'se puede crear hasta el límite del plan');
select throws_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                          values (%L, %L, %L, %L, 'Una de más')$$, :'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new'),
  'P0001', null, 'límite: no se crea una oportunidad activa más allá del plan');
select lives_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                         values (%L, %L, %L, %L, 'Ganada con el límite lleno')$$, :'org_a', :'contact_ana', :'pipeline_a', :'stage_a_won'),
  'una venta ya ganada no cuenta como activa');
select throws_ok(format($$update public.leads set stage_id = %L where title = 'Ganada con el límite lleno'$$, :'stage_a_new'),
  'P0001', null, 'límite: reabrir tampoco rebasa el plan');
select lives_ok(format($$update public.leads set stage_id = %L where title = 'La última que cabe'$$, :'stage_a_lost'),
  'cerrar una libera un lugar');
select lives_ok(format($$update public.leads set stage_id = %L where title = 'Ganada con el límite lleno'$$, :'stage_a_contacted'),
  'y con ese lugar se puede reabrir otra');
select lives_ok(format($$update public.leads set stage_id = %L where title = 'Ganada con el límite lleno'$$, :'stage_a_new'),
  'moverla entre etapas abiertas no cuenta otra vez');
select pg_temp.login_as(:'admin_a');
select lives_ok(format($$update public.leads set deleted_at = now() where title = 'Ganada con el límite lleno'$$),
  'borrar libera un lugar');
select lives_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                         values (%L, %L, %L, %L, 'Ocupa el lugar')$$, :'org_a', :'contact_ana', :'pipeline_a', :'stage_a_new'),
  'y se ocupa con una nueva');
select throws_ok(format($$update public.leads set deleted_at = null where title = 'Ganada con el límite lleno'$$),
  'P0001', null, 'límite: restaurar tampoco rebasa el plan');
select pg_temp.login_as(:'owner_b');
select lives_ok(format($$insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title)
                         values (%L, %L, %L, %L, 'B no se afecta')$$, :'org_b', :'contact_carla', :'pipeline_b', :'stage_b_new'),
  'el límite cuenta por organización');
select pg_temp.logout();
select is((select max_active_leads from public.plans where code = 'free'), (
  select count(*)::int from public.leads where organization_id = :'org_a' and deleted_at is null and status = 'open'),
  'la Org A quedó exactamente en su límite');
update public.plans set max_active_leads = 200 where code = 'free';

-- ── 9. Bitácora, uso y responsable ──────────────────────────────────────────
select is((select count(*)::int from public.usage_events where organization_id = :'org_a' and event_type = 'lead.created'),
  (select count(*)::int from public.leads where organization_id = :'org_a'), 'cada oportunidad creada registra un evento de uso');
select is((select count(*)::int from public.usage_events where organization_id = :'org_a' and event_type = 'lead.won'), 3,
  'cada venta ganada registra un evento lead.won (al mover y al crear en Ganado)');
select is((select array_agg(action order by id)::text from public.audit_logs
           where table_name = 'leads' and record_id = :'lead_beto' and action in ('soft_delete', 'restore')),
  '{soft_delete,restore,soft_delete}', 'la bitácora distingue borrado y restauración de oportunidades');
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.audit_logs where table_name = 'leads'), 0, 'member_a no ve la bitácora');
select pg_temp.logout();

-- La lista con búsqueda: servicio y contacto, sin acentos.
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.lead_list where search_text like '%afinacion%' and title = 'Afinación mayor'), 1,
  'lead_list busca por el servicio sin acentos');
select is((select count(*)::int from public.lead_list where search_text like '%ana%' and contact_id = :'contact_ana') > 0, true,
  'lead_list busca por el nombre del contacto');
select is((select contact_name from public.lead_list where id = :'lead_ana'), 'Ana', 'lead_list trae el nombre del contacto');

-- Si el responsable sale del negocio, la oportunidad queda sin responsable y él pierde el acceso.
select pg_temp.logout();
delete from public.organization_members where organization_id = :'org_a' and user_id = :'member_a';
select is((select owner_id from public.leads where id = :'lead_ana'), null::uuid, 'la oportunidad queda sin responsable');
select pg_temp.login_as(:'member_a');
select is((select count(*)::int from public.leads), 0, 'un ex miembro ya no ve oportunidades');
select is((select count(*)::int from public.activities), 0, 'ni su historial');
update public.leads set title = 'Hackeada' where id = :'lead_ana';
select pg_temp.logout();
select is((select title from public.leads where id = :'lead_ana'), 'Afinación mayor', 'ni las edita');
select lives_ok(format($$delete from auth.users where id = %L$$, :'member_a'), 'se puede borrar la cuenta de quien creó y movió oportunidades');
select is((select created_by from public.leads where id = :'lead_ana'), null::uuid, 'la oportunidad queda sin autor');

select * from finish();
rollback;
