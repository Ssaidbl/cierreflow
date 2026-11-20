// Datos del video: solo la base de Supabase LOCAL (contenedor de la CLI, `docker exec`). No hay ninguna ruta a
// producción: ni URL remota, ni llave secreta, ni `--linked`.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'

export const LOCAL_DB_CONTAINER = 'supabase_db_cierreflow'
export const DEMO_PASSWORD = 'CierreFlow-Demo-2026'
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost'])

export function sqlLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`
}

export function localSql(sql) {
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      LOCAL_DB_CONTAINER,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-X',
      '-qtA',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input: sql, encoding: 'utf8' },
  ).trim()
}

export function isLocalUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)
  } catch {
    return false
  }
}

/**
 * URL y llave publicable de Supabase local (`supabase status`). Falla si no está encendido o si la URL no es local.
 * La llave nunca se imprime.
 */
export function localSupabase() {
  let output
  try {
    output = execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    throw new Error(
      'Supabase local no está encendido. Enciende Docker Desktop y corre `pnpm db:start`.',
    )
  }
  const status = JSON.parse(output.slice(output.indexOf('{')))
  if (!isLocalUrl(status.API_URL)) {
    throw new Error(`La API de Supabase no es local (${status.API_URL}); no se continúa.`)
  }
  if (!String(status.PUBLISHABLE_KEY ?? '').startsWith('sb_publishable_')) {
    throw new Error('supabase status no devolvió una llave publicable local.')
  }
  return { apiUrl: status.API_URL, publishableKey: status.PUBLISHABLE_KEY }
}

/**
 * Huella de cada tabla del esquema public y de las cuentas de Auth (la misma idea que
 * tests/e2e/support/seed-guard.ts). Antes y después del video debe ser igual: la seed queda intacta.
 */
export function fingerprint() {
  const tables = localSql(
    `select tablename from pg_tables where schemaname = 'public' order by tablename;`,
  )
    .split('\n')
    .filter(Boolean)
  const parts = [
    ...tables.map(
      (table) =>
        `select 'public.${table}' || ' ' || count(*) || ' ' || md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public."${table}" t`,
    ),
    `select 'auth.users ' || count(*) || ' ' || md5(coalesce(string_agg(u.id || u.email || u.raw_user_meta_data::text, '|' order by u.id), '')) from auth.users u`,
  ]
  const rows = localSql(`${parts.join('\nunion all\n')};`)
    .split('\n')
    .filter(Boolean)
  return new Map(
    rows.map((row) => {
      const [name = '', ...rest] = row.split(' ')
      return [name, rest.join(' ')]
    }),
  )
}

export function fingerprintChanges(before, after) {
  return [...new Set([...before.keys(), ...after.keys()])].filter(
    (name) => before.get(name) !== after.get(name),
  )
}

/** "Ana Demo" → Ana / Demo. Con `first` ("Familia Garza"), ese inicio es el nombre y el resto, el apellido. */
export function splitName(full, first = null) {
  if (first && full.startsWith(first)) {
    return { first, last: full.slice(first.length).trim() || null }
  }
  const [head = full, ...rest] = full.split(' ')
  return { first: head, last: rest.join(' ') || null }
}

/**
 * Cambia las etapas del embudo por defecto por las del config (`etapas`), como lo haría el dueño en Ajustes: las
 * abiertas en orden, luego la ganada y la perdida. Corre dentro de la transacción de createDemoBusiness, cuando el
 * negocio todavía no tiene oportunidades.
 */
export function replaceStagesSql(org, etapas) {
  const open = `array[${etapas.abiertas.map(sqlLiteral).join(', ')}]::text[]`
  return `
      do $stages$
      declare
        v_org uuid := ${org};
        v_pipeline uuid := (select id from public.pipelines where organization_id = ${org} and is_default);
        v_open text[] := ${open};
        v_have integer;
      begin
        -- Sobran abiertas: se borran las últimas (el embudo conserva al menos una).
        delete from public.pipeline_stages where id in (
          select id from (
            select id, row_number() over (order by position) as n
            from public.pipeline_stages where pipeline_id = v_pipeline and stage_type = 'open') r
          where r.n > cardinality(v_open));
        -- Nombres y posiciones temporales para no chocar con los únicos (pipeline, nombre) y (pipeline, posición).
        update public.pipeline_stages set name = '__demo_' || id, position = position + 1000
        where pipeline_id = v_pipeline;
        select count(*) into v_have from public.pipeline_stages
        where pipeline_id = v_pipeline and stage_type = 'open';
        insert into public.pipeline_stages (organization_id, pipeline_id, name, stage_type, position)
        select v_org, v_pipeline, '__demo_new_' || g, 'open', 2000 + g
        from generate_series(1, cardinality(v_open) - v_have) as g;
        update public.pipeline_stages s set name = v_open[r.n], position = r.n - 1
        from (
          select id, row_number() over (order by position) as n
          from public.pipeline_stages where pipeline_id = v_pipeline and stage_type = 'open') r
        where s.id = r.id;
        update public.pipeline_stages set name = ${sqlLiteral(etapas.ganada)}, position = cardinality(v_open)
        where pipeline_id = v_pipeline and stage_type = 'won';
        update public.pipeline_stages set name = ${sqlLiteral(etapas.perdida)}, position = cardinality(v_open) + 1
        where pipeline_id = v_pipeline and stage_type = 'lost';
      end
      $stages$;`
}

/**
 * Próximo seguimiento de cada oportunidad: `seguimientoDias` días desde ahora (negativo = vencido hace N días; por
 * defecto, vencido ayer o programado en 2 días) o sin fecha.
 */
export function followUpSql(op) {
  if (op.seguimiento === 'sin') return 'null'
  const days = Number(op.seguimientoDias ?? (op.seguimiento === 'vencido' ? -1 : 2))
  return `now() + interval '${Math.trunc(days)} days'`
}

/**
 * Negocio temporal del video: una cuenta owner (correo de example.com, ya aceptó los términos), el negocio con el
 * giro del config, la plantilla de WhatsApp, los clientes con su oportunidad y 6 contactos más. Todo con
 * nombres "… Demo" y teléfonos del rango ficticio 555-01xx. `cleanup()` lo borra todo (el negocio en cascada y
 * la cuenta).
 */
export function createDemoBusiness(config) {
  const tag = `${Date.now().toString(36)}${randomUUID().slice(0, 6)}`
  const ownerId = randomUUID()
  const email = `demo.video.${tag}@example.com`
  const o = sqlLiteral(ownerId)
  const org = `(select organization_id from public.organization_members where user_id = ${o} and role = 'owner')`
  const cleanup = () => {
    localSql(`
      delete from public.organizations where id in (
        select organization_id from public.organization_members where user_id = ${o} and role = 'owner');
      delete from auth.users where id = ${o};
    `)
  }

  const clients = config.oportunidades.map((op, index) => ({
    ...op,
    ...splitName(op.cliente, op.nombre),
    age: op.creadaHace ?? Math.max(1, 9 - index * 2),
  }))
  const extras = config.extras.map((extra, index) => ({
    ...extra,
    ...splitName(extra.nombre),
    age: 15 + index,
  }))
  const contactRows = [
    ...clients.map((c) => [c.first, c.last, c.telefono, c.age]),
    ...extras.map((c) => [c.first, c.last, c.telefono, c.age]),
  ]
    .map(
      ([first, last, phone, age]) =>
        `(${sqlLiteral(first)}, ${last ? sqlLiteral(last) : 'null'}, ${sqlLiteral(phone)}, interval '${age} days')`,
    )
    .join(',\n      ')
  const leadRows = clients
    .map(
      (c) =>
        `(${sqlLiteral(c.telefono)}, ${sqlLiteral(c.etapa)}, ${sqlLiteral(c.titulo)}, ${Number(c.valor).toFixed(2)}, ${followUpSql(c)}, interval '${c.age} days')`,
    )
    .join(',\n      ')

  try {
    localSql(`
      begin;
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
        email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token,
        reauthentication_token)
      values ('00000000-0000-0000-0000-000000000000', ${o}, 'authenticated', 'authenticated', ${sqlLiteral(email)},
        extensions.crypt(${sqlLiteral(DEMO_PASSWORD)}, extensions.gen_salt('bf')), now(),
        '{"provider": "email", "providers": ["email"]}', jsonb_build_object('full_name', ${sqlLiteral(config.usuario)}),
        now(), now(), '', '', '', '', '', '', '', '');
      insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), ${o}, ${o}, 'email',
        jsonb_build_object('sub', ${o}, 'email', ${sqlLiteral(email)}, 'email_verified', true, 'phone_verified', false),
        now(), now(), now());
      insert into public.terms_acceptances (user_id, terms_version)
      select ${o}, (select max(v.version) from public.terms_versions v);

      select set_config('request.jwt.claims', json_build_object('sub', ${o}, 'role', 'authenticated')::text, true);
      select public.create_organization(${sqlLiteral(config.taller)}, null, ${sqlLiteral(config.sector)});
      select set_config('request.jwt.claims', '', true);
${config.etapas ? replaceStagesSql(org, config.etapas) : ''}

      -- Si el giro ya trae una plantilla con ese nombre (p. ej. "Seguimiento de cotización"), se usa el texto del JSON.
      insert into public.message_templates (organization_id, name, body, sort_order, created_by)
      values (${org}, ${sqlLiteral(config.plantilla.nombre)}, ${sqlLiteral(config.plantilla.texto)}, 0, ${o})
      on conflict (organization_id, lower(name)) do update set body = excluded.body, sort_order = 0;

      insert into public.contacts (organization_id, first_name, last_name, phone, owner_id, created_by, created_at)
      select ${org}, c.first_name, c.last_name, c.phone, ${o}, ${o}, now() - c.age
      from (values
      ${contactRows}
      ) as c(first_name, last_name, phone, age);

      insert into public.leads (organization_id, contact_id, pipeline_id, stage_id, title, value, next_follow_up_at,
                                owner_id, created_by, created_at)
      select c.organization_id, c.id, p.id, s.id, l.title, l.value, l.follow_up, ${o}, ${o}, now() - l.age
      from (values
      ${leadRows}
      ) as l(phone, stage, title, value, follow_up, age)
      join public.contacts c on c.organization_id = ${org} and c.phone = l.phone
      join public.pipelines p on p.organization_id = c.organization_id and p.is_default
      join public.pipeline_stages s on s.pipeline_id = p.id and s.name = l.stage;
      commit;
    `)
    const organizationId = localSql(`select ${org};`)
    const leads = Number(
      localSql(`select count(*) from public.leads where organization_id = ${org};`),
    )
    if (!organizationId || leads !== clients.length) {
      throw new Error(
        `El negocio demo quedó incompleto (${leads} de ${clients.length} oportunidades). ¿Las etapas del config existen en el embudo del giro "${config.sector}"?`,
      )
    }
    return { organizationId, email, password: DEMO_PASSWORD, cleanup }
  } catch (error) {
    cleanup()
    throw error
  }
}
