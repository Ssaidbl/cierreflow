// Lógica pura de `pnpm admin:set-plan` (scripts/admin-set-plan.mjs): leer las opciones, validarlas, armar el SQL
// y los mensajes. Sin efectos: lo prueba tests/unit/admin-plan.test.ts.
//
// El SQL se arma SOLO con valores ya validados y cada texto pasa por sqlLiteral (comillas simples duplicadas).
// Las funciones que se llaman (private.admin_*) vuelven a validar todo en la base.

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const PLAN_CODE_PATTERN = /^[a-z0-9_]{2,40}$/
export const MAX_SEARCH_LENGTH = 100
export const MAX_REFERENCE_LENGTH = 200
/** Días para exportar los datos después de que termina el servicio (Términos y condiciones §2). */
export const EXPORT_DAYS = 30

/** Error para la persona que usa el comando: el mensaje ya está en español y se muestra tal cual. */
export class AdminPlanError extends Error {
  constructor(message, { showHelp = false } = {}) {
    super(message)
    this.name = 'AdminPlanError'
    this.showHelp = showHelp
  }
}

export const HELP = `Plan de un negocio de CierreFlow (solo para el administrador).
Usa tu sesión de la CLI de Supabase (pnpm exec supabase login); nunca una llave secreta.

Cómo se usa:

  pnpm admin:set-plan --produccion --buscar "Taller"
      Busca negocios por nombre, correo del dueño o id (máximo 20) y muestra su id.

  pnpm admin:set-plan --produccion --negocio <id>
      Muestra el negocio: plan, estado, hasta cuándo está pagado y si el dueño aceptó los términos.

  pnpm admin:set-plan --produccion --negocio <id> --plan fundador --pagado-hasta 2026-12-19 [--referencia "Transferencia folio 1234"]
      Asigna un plan. "Pagado hasta" es el último día que cubre el pago (formato AAAA-MM-DD).

  pnpm admin:set-plan --produccion --negocio <id> --renovar [--referencia "Transferencia folio 5678"]
      Registra el pago de un mes más del mismo plan (del 19 de diciembre al 19 de enero).

  pnpm admin:set-plan --produccion --negocio <id> --cancelar [--termina 2026-11-25]
      Cancela el plan. El servicio sigue hasta su "pagado hasta" y después tiene ${EXPORT_DAYS} días para exportar
      sus datos. No hay reembolsos. --termina solo si el cliente pide terminar antes (entre hoy y ese día).

  pnpm admin:set-plan --ayuda
      Muestra esta ayuda.

Dónde:
  --produccion   La base real, la de tus clientes (el proyecto vinculado a la CLI de Supabase).
  --local        Tu Supabase local, para practicar.

Antes de cambiar algo te muestra el negocio y el cambio, y te pide escribir SI para confirmar.
--si confirma sin preguntar (solo para pruebas automáticas).`

const FLAGS = {
  '--produccion': { key: 'production', takesValue: false },
  '--local': { key: 'local', takesValue: false },
  '--buscar': { key: 'search', takesValue: true },
  '--negocio': { key: 'organizationId', takesValue: true },
  '--plan': { key: 'plan', takesValue: true },
  '--pagado-hasta': { key: 'paidUntil', takesValue: true },
  '--referencia': { key: 'reference', takesValue: true },
  '--renovar': { key: 'renew', takesValue: false },
  '--cancelar': { key: 'cancel', takesValue: false },
  '--termina': { key: 'serviceEndsOn', takesValue: true },
  '--si': { key: 'yes', takesValue: false },
  '--ayuda': { key: 'help', takesValue: false },
}
const ALIASES = { '-h': '--ayuda', '--help': '--ayuda' }

// Caracteres de control (saltos de línea, tabuladores, NUL…): no caben en un nombre ni en un folio.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/

// ── Días de calendario ("2026-12-19"): sin zona horaria, calculados en UTC para que no se recorran ──────────

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

function parseDay(day) {
  const match = DAY_PATTERN.exec(day ?? '')
  if (!match) return null
  const [year, month, date] = match.slice(1).map(Number)
  const value = new Date(Date.UTC(year, month - 1, date))
  return value.getUTCFullYear() === year &&
    value.getUTCMonth() === month - 1 &&
    value.getUTCDate() === date
    ? value
    : null
}

const pad = (value) => String(value).padStart(2, '0')
const toDay = (date) =>
  `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`

function requireDay(day) {
  const value = parseDay(day)
  if (!value) throw new RangeError(`No es un día válido: ${day}`)
  return value
}

/** ¿Es un día que existe, escrito AAAA-MM-DD? ("2027-02-29" no). */
export function isCalendarDate(text) {
  return parseDay(text) !== null
}

export function addDays(day, days) {
  const value = requireDay(day)
  value.setUTCDate(value.getUTCDate() + days)
  return toDay(value)
}

/** Un mes después, el mismo día; si el mes no lo tiene, el último ("2027-01-31" → "2027-02-28"). */
export function addOneMonth(day) {
  const value = requireDay(day)
  const year = value.getUTCFullYear()
  const month = value.getUTCMonth() + 1
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return toDay(new Date(Date.UTC(year, month, Math.min(value.getUTCDate(), lastDay))))
}

const longDay = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'UTC' })
const longDayInMexico = new Intl.DateTimeFormat('es-MX', {
  dateStyle: 'long',
  timeZone: 'America/Mexico_City',
})

/** "19 de diciembre de 2026", o "—" si no hay fecha. */
export function formatDay(day) {
  if (!day) return '—'
  const value = parseDay(day)
  return value ? longDay.format(value) : String(day)
}

// ── Opciones ──────────────────────────────────────────────────────────────────────────────────────────────────

function readFlags(argv) {
  const values = {}
  for (let index = 0; index < argv.length; index++) {
    let token = argv[index]
    // pnpm puede pasar un "--" suelto antes de las opciones.
    if (token === '--') continue
    let inlineValue
    const equals = token.indexOf('=')
    if (token.startsWith('--') && equals > 2) {
      inlineValue = token.slice(equals + 1)
      token = token.slice(0, equals)
    }
    token = ALIASES[token] ?? token
    if (!token.startsWith('-')) {
      throw new AdminPlanError(
        `No entiendo "${token}". Cada dato va después de su opción, por ejemplo --buscar "Taller".`,
        { showHelp: true },
      )
    }
    const flag = FLAGS[token]
    if (!flag) throw new AdminPlanError(`No conozco la opción ${token}.`, { showHelp: true })
    if (Object.hasOwn(values, flag.key)) {
      throw new AdminPlanError(`La opción ${token} está repetida.`)
    }
    if (!flag.takesValue) {
      if (inlineValue !== undefined) throw new AdminPlanError(`${token} no lleva valor.`)
      values[flag.key] = true
      continue
    }
    let value = inlineValue
    if (value === undefined) {
      const next = argv[index + 1]
      if (next !== undefined && !next.startsWith('--')) {
        value = next
        index++
      }
    }
    if (value === undefined) throw new AdminPlanError(`Falta el valor de ${token}.`)
    values[flag.key] = value
  }
  return values
}

function cleanText(value, label, maxLength) {
  const text = value.trim()
  if (CONTROL_CHARACTERS.test(text)) {
    throw new AdminPlanError(`${label} tiene caracteres no permitidos (como saltos de línea).`)
  }
  if (text.length > maxLength) {
    throw new AdminPlanError(`${label} tiene máximo ${maxLength} caracteres.`)
  }
  return text
}

function validDay(value, flag) {
  const day = value.trim()
  if (!isCalendarDate(day)) {
    throw new AdminPlanError(
      `La fecha de ${flag} debe ser un día que exista, escrito AAAA-MM-DD (por ejemplo 2026-12-19). Recibí "${value}".`,
    )
  }
  return day
}

/**
 * Lee y valida las opciones. Devuelve { action, target, ... } con action: 'help' | 'search' | 'show' | 'assign'
 * | 'renew' | 'cancel' y target: 'remote' (--produccion) | 'local'. Cualquier error lanza AdminPlanError.
 */
export function parseArgs(argv) {
  const flags = readFlags(argv)
  if (flags.help) return { action: 'help' }

  if (Boolean(flags.production) === Boolean(flags.local)) {
    throw new AdminPlanError(
      flags.production
        ? 'Usa --produccion o --local, no los dos.'
        : 'Indica en qué base trabajar: --produccion (la de tus clientes) o --local (la de pruebas en tu computadora).',
      { showHelp: !flags.production },
    )
  }
  const target = flags.production ? 'remote' : 'local'
  const yes = Boolean(flags.yes)

  if (flags.search !== undefined && flags.organizationId !== undefined) {
    throw new AdminPlanError('Usa --buscar o --negocio, no los dos.')
  }
  const changeFlags = ['plan', 'paidUntil', 'reference', 'renew', 'cancel', 'serviceEndsOn']

  if (flags.search !== undefined) {
    if (changeFlags.some((key) => flags[key] !== undefined)) {
      throw new AdminPlanError('--buscar solo busca. Para cambiar un plan usa --negocio <id>.')
    }
    const search = cleanText(flags.search, 'La búsqueda', MAX_SEARCH_LENGTH)
    if (search === '')
      throw new AdminPlanError('Escribe qué buscar: parte del nombre o del correo.')
    return { action: 'search', target, search, yes }
  }

  if (flags.organizationId === undefined) {
    throw new AdminPlanError(
      'Indica el negocio: --buscar "nombre o correo" para encontrarlo, o --negocio <id> si ya tienes su id.',
      { showHelp: true },
    )
  }
  const organizationId = flags.organizationId.trim().toLowerCase()
  if (!UUID_PATTERN.test(organizationId)) {
    throw new AdminPlanError(
      `"${flags.organizationId}" no es un id de negocio. Es un texto largo con guiones; encuéntralo con --buscar.`,
    )
  }

  const actions = ['plan', 'renew', 'cancel'].filter((key) => flags[key] !== undefined)
  if (actions.length > 1) {
    throw new AdminPlanError('Usa solo una de estas opciones: --plan, --renovar o --cancelar.')
  }
  if (flags.paidUntil !== undefined && flags.plan === undefined) {
    throw new AdminPlanError(
      flags.renew
        ? 'Con --renovar la fecha se calcula sola (un mes más). Para poner otra fecha usa --plan y --pagado-hasta.'
        : '--pagado-hasta va junto con --plan.',
    )
  }
  if (flags.reference !== undefined && flags.plan === undefined && !flags.renew) {
    throw new AdminPlanError('--referencia va junto con --plan o --renovar.')
  }
  if (flags.serviceEndsOn !== undefined && !flags.cancel) {
    throw new AdminPlanError('--termina va junto con --cancelar.')
  }
  const reference =
    flags.reference === undefined
      ? null
      : cleanText(flags.reference, 'La referencia', MAX_REFERENCE_LENGTH) || null

  if (flags.plan !== undefined) {
    const planCode = flags.plan.trim().toLowerCase()
    if (!PLAN_CODE_PATTERN.test(planCode)) {
      throw new AdminPlanError(
        `"${flags.plan}" no es una clave de plan. Usa la clave, por ejemplo: --plan fundador.`,
      )
    }
    const paidUntil =
      flags.paidUntil === undefined ? null : validDay(flags.paidUntil, '--pagado-hasta')
    return { action: 'assign', target, organizationId, planCode, paidUntil, reference, yes }
  }
  if (flags.renew) return { action: 'renew', target, organizationId, reference, yes }
  if (flags.cancel) {
    const serviceEndsOn =
      flags.serviceEndsOn === undefined ? null : validDay(flags.serviceEndsOn, '--termina')
    return { action: 'cancel', target, organizationId, serviceEndsOn, yes }
  }
  return { action: 'show', target, organizationId, yes }
}

// ── SQL ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Único punto donde un valor entra al SQL: literal entre comillas simples, con las comillas internas dobladas. */
export function sqlLiteral(value) {
  if (value === null || value === undefined) return 'null'
  const text = String(value)
  if (text.includes('\u0000')) throw new AdminPlanError('El texto tiene un carácter no permitido.')
  return `'${text.replaceAll("'", "''")}'`
}

// Fechas como texto: con --output-format json, la CLI escribe un date como "2026-12-19T00:00:00Z".
const TODAY_SQL = `(now() at time zone coalesce(st.timezone, 'America/Mexico_City'))::date::text`

export function findSql(search) {
  return `select f.organization_id, f.name, f.owner_email, f.plan as plan_name, f.status,
  f.paid_until::text as paid_until, f.terms_accepted, f.created_at, ${TODAY_SQL} as today
from private.admin_find_organizations(${sqlLiteral(search)}) f
left join public.organization_settings st on st.organization_id = f.organization_id
order by f.name, f.organization_id`
}

/** El negocio con lo necesario para mostrar y validar un cambio: su plan, su "hoy" y los planes disponibles. */
export function businessSql(organizationId) {
  const id = sqlLiteral(organizationId)
  return `select f.organization_id, f.name, f.owner_email, f.plan as plan_name, p.code as plan_code,
  p.price_monthly::float8 as price_monthly, f.status, f.paid_until::text as paid_until, f.terms_accepted,
  ${TODAY_SQL} as today,
  (select coalesce(jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name,
                                                'price_monthly', x.price_monthly::float8) order by x.sort_order),
                   '[]'::jsonb)
   from public.plans x where x.is_active) as plans
from private.admin_find_organizations(${id}) f
join public.organization_subscriptions s on s.organization_id = f.organization_id
join public.plans p on p.id = s.plan_id
left join public.organization_settings st on st.organization_id = f.organization_id
where f.organization_id = ${id}::uuid`
}

export function setPlanSql({ organizationId, planCode, paidUntil, reference }) {
  const date = paidUntil ? `${sqlLiteral(paidUntil)}::date` : 'null'
  return `select private.admin_set_plan(${sqlLiteral(organizationId)}::uuid, ${sqlLiteral(planCode)}, ${date}, ${sqlLiteral(reference)}) as result`
}

export function cancelSql({ organizationId, serviceEndsOn }) {
  const date = serviceEndsOn ? `, ${sqlLiteral(serviceEndsOn)}::date` : ''
  return `select private.admin_cancel_plan(${sqlLiteral(organizationId)}::uuid${date}) as result`
}

/**
 * Argumentos de `supabase db query`. Lecturas con --read-only (en producción no piden confirmación y corren como
 * supabase_read_only_user, que puede ejecutar private.admin_find_organizations por un grant de la migración);
 * escrituras en producción con --yes, porque la confirmación ya la dio la persona en este comando (corren como
 * postgres, comprobado el 2026-11-19).
 */
export function supabaseQueryArgs({ target, sql, write = false }) {
  const args = ['db', 'query']
  if (target === 'remote') args.push('--remote')
  args.push('--output-format', 'json', '--agent', 'no')
  if (!write) args.push('--read-only')
  else if (target === 'remote') args.push('--yes')
  args.push(sql)
  return args
}

function parseJson(text) {
  const trimmed = (text ?? '').trim()
  for (const candidate of [trimmed, trimmed.slice(Math.max(0, trimmed.search(/[[{]/)))]) {
    try {
      return JSON.parse(candidate)
    } catch {
      // Se prueba la siguiente forma.
    }
  }
  return undefined
}

/**
 * Mensaje de la base sin el prefijo técnico de la CLI. En local: "failed to execute query: error: …". En producción
 * (la CLI usa la API de Supabase; comprobado el 2026-11-19): 'unexpected status 400: {"message":"Failed to run sql
 * query: ERROR:  P0001: …\n"}'. Se queda solo la primera línea (sin el CONTEXT de PL/pgSQL).
 */
export function cleanErrorMessage(message) {
  let text = String(message ?? '').trim()
  const remote = /^unexpected status \d+:\s*([\s\S]*)$/i.exec(text)
  if (remote) {
    const body = parseJson(remote[1])
    text = body && typeof body.message === 'string' ? body.message : remote[1]
  }
  return (
    text
      .replace(/^failed to run sql query:\s*/i, '')
      .replace(/^failed to execute query:\s*/i, '')
      .replace(/^error:\s*(?:[0-9A-Z]{5}:\s*)?/i, '')
      .split('\n')[0] ?? ''
  ).trim()
}

/** Filas de la respuesta de la CLI (un arreglo JSON) o AdminPlanError con el mensaje en limpio. */
export function parseQueryOutput({ stdout, stderr, status }) {
  const parsed = parseJson(stdout)
  if (status === 0 && Array.isArray(parsed)) return parsed
  if (parsed && typeof parsed === 'object' && parsed.error) {
    const message = cleanErrorMessage(parsed.error.message) || 'La CLI de Supabase falló.'
    const suggestion = parsed.error.code === 'DbQueryExecError' ? '' : parsed.error.suggestion
    throw new AdminPlanError(suggestion ? `${message}\n${suggestion}` : message)
  }
  const detail = [stderr, stdout]
    .map((text) => (text ?? '').trim())
    .filter(Boolean)
    .join('\n')
  throw new AdminPlanError(
    `La CLI de Supabase no respondió como se esperaba.${detail ? `\n${detail}` : ''}`,
  )
}

// ── Mensajes ──────────────────────────────────────────────────────────────────────────────────────────────────

export function targetLabel(target) {
  return target === 'remote'
    ? 'Base de datos: PRODUCCIÓN (la de tus clientes)'
    : 'Base de datos: local (pruebas en esta computadora)'
}

const targetFlag = (target) => (target === 'remote' ? '--produccion' : '--local')

/** "activo", "pago vencido" (pasó su "pagado hasta"), "cancelado"… */
export function statusText(status, paidUntil, today) {
  if (status === 'canceled') return 'cancelado'
  if (status === 'past_due' || (paidUntil && today && paidUntil < today)) return 'pago vencido'
  if (status === 'trialing') return 'en prueba'
  if (status === 'active') return 'activo'
  return String(status)
}

const yesNo = (value) => (value ? 'Sí' : 'No')

export function describeBusiness(info) {
  return [
    `Negocio: ${info.name}`,
    `  Id: ${info.organization_id}`,
    `  Propietario: ${info.owner_email}`,
    `  Plan: ${info.plan_name} (${statusText(info.status, info.paid_until, info.today)})`,
    `  Pagado hasta: ${formatDay(info.paid_until)}`,
    `  El propietario aceptó los Términos y condiciones vigentes: ${yesNo(info.terms_accepted)}`,
  ].join('\n')
}

export function searchReport(search, rows, target) {
  if (rows.length === 0) {
    return `No encontré negocios con "${search}". Prueba con otra parte del nombre o con el correo del dueño.`
  }
  const lines = [
    `Encontré ${rows.length} ${rows.length === 1 ? 'negocio' : 'negocios'} con "${search}":`,
  ]
  rows.forEach((row, index) => {
    lines.push(
      '',
      `${index + 1}. ${row.name}`,
      `   Id: ${row.organization_id}`,
      `   Propietario: ${row.owner_email}`,
      `   Plan: ${row.plan_name} (${statusText(row.status, row.paid_until, row.today)}) · Pagado hasta: ${formatDay(row.paid_until)}`,
      `   Aceptó los términos vigentes: ${yesNo(row.terms_accepted)} · Creado el ${longDayInMexico.format(new Date(row.created_at))}`,
    )
  })
  if (rows.length >= 20) {
    lines.push('', 'Solo se muestran los primeros 20. Escribe algo más específico para ver otros.')
  }
  lines.push('', `Para ver uno: pnpm admin:set-plan ${targetFlag(target)} --negocio <id>`)
  return lines.join('\n')
}

export function showHint(info, target) {
  const base = `pnpm admin:set-plan ${targetFlag(target)} --negocio ${info.organization_id}`
  return [
    'Para cambiarlo:',
    `  ${base} --plan fundador --pagado-hasta AAAA-MM-DD --referencia "folio"`,
    `  ${base} --renovar --referencia "folio"`,
    `  ${base} --cancelar`,
  ].join('\n')
}

function requireTerms(info, plan) {
  if (plan.price_monthly > 0 && !info.terms_accepted) {
    throw new AdminPlanError(
      `El propietario de este negocio (${info.owner_email}) todavía no acepta los Términos y condiciones vigentes. Pídele que entre a CierreFlow y los acepte; después repite el comando.`,
    )
  }
}

function assignment(info, planCode, paidUntil) {
  const plan = info.plans.find((item) => item.code === planCode)
  if (!plan) {
    throw new AdminPlanError(
      `No existe el plan "${planCode}". Planes disponibles: ${info.plans.map((item) => item.code).join(', ')}.`,
    )
  }
  if (plan.price_monthly > 0 && !paidUntil) {
    throw new AdminPlanError(
      `El plan ${plan.name} tiene cobro: indica hasta qué día queda pagado con --pagado-hasta AAAA-MM-DD.`,
    )
  }
  if (plan.price_monthly === 0 && paidUntil) {
    throw new AdminPlanError(`El plan ${plan.name} no tiene cobro: quita --pagado-hasta.`)
  }
  if (paidUntil && paidUntil < info.today) {
    throw new AdminPlanError(
      `La fecha de --pagado-hasta (${formatDay(paidUntil)}) ya pasó: hoy es ${formatDay(info.today)}. Revisa la fecha.`,
    )
  }
  requireTerms(info, plan)
  return plan
}

/**
 * Qué va a cambiar (renglones para confirmar) y el SQL que lo hace. Valida contra los datos del negocio para
 * avisar antes de preguntar; la base vuelve a validar todo al ejecutar.
 */
export function planChange(info, options) {
  const lines = ['Cambio:']
  const status = statusText(info.status, info.paid_until, info.today)

  if (options.action === 'assign' || options.action === 'renew') {
    let planCode = options.planCode
    let paidUntil = options.paidUntil
    if (options.action === 'renew') {
      if (!info.paid_until) {
        throw new AdminPlanError(
          `Este negocio no tiene fecha de "pagado hasta" (plan ${info.plan_name}): no hay pago que renovar. Para asignarle un plan usa --plan fundador --pagado-hasta AAAA-MM-DD.`,
        )
      }
      planCode = info.plan_code
      paidUntil = addOneMonth(info.paid_until)
      if (paidUntil < info.today) {
        throw new AdminPlanError(
          `Renovar un mes lo deja pagado hasta el ${formatDay(paidUntil)}, que ya pasó. Usa --plan ${info.plan_code} --pagado-hasta AAAA-MM-DD con el último día que cubre su pago.`,
        )
      }
    }
    const plan = assignment(info, planCode, paidUntil)
    lines.push(
      plan.code === info.plan_code
        ? `  Plan: ${plan.name} (sin cambio)`
        : `  Plan: ${info.plan_name} → ${plan.name}`,
    )
    if (status !== 'activo') lines.push(`  Estado: ${status} → activo`)
    lines.push(`  Pagado hasta: ${formatDay(info.paid_until)} → ${formatDay(paidUntil)}`)
    if (options.reference) lines.push(`  Referencia del pago: ${options.reference}`)
    return {
      lines,
      sql: setPlanSql({
        organizationId: info.organization_id,
        planCode: plan.code,
        paidUntil,
        reference: options.reference,
      }),
    }
  }

  if (options.action === 'cancel') {
    if (info.status === 'canceled') {
      throw new AdminPlanError('El plan de este negocio ya está cancelado.')
    }
    // Último día de servicio: el pagado, o hoy si no tiene fecha o si su pago ya venció (así sus 30 días para
    // exportar cuentan desde mañana). Igual que private.admin_cancel_plan.
    const overdue = Boolean(info.paid_until && info.paid_until < info.today)
    const lastPaid = info.paid_until && !overdue ? info.paid_until : info.today
    const serviceEndsOn = options.serviceEndsOn ?? lastPaid
    if (options.serviceEndsOn && (serviceEndsOn < info.today || serviceEndsOn > lastPaid)) {
      throw new AdminPlanError(
        `Con --termina, el servicio puede terminar entre hoy (${formatDay(info.today)}) y su último día pagado (${formatDay(lastPaid)}).`,
      )
    }
    lines.push(`  Estado: ${status} → cancelado`)
    if (overdue) {
      lines.push(
        `  Su pago venció el ${formatDay(info.paid_until)}: el servicio termina hoy ("pagado hasta" no cambia).`,
      )
    } else if (info.paid_until && serviceEndsOn !== info.paid_until) {
      lines.push(`  Pagado hasta: ${formatDay(info.paid_until)} → ${formatDay(serviceEndsOn)}`)
    }
    lines.push(
      `  El servicio termina el ${formatDay(serviceEndsOn)}${serviceEndsOn === info.today ? ' (hoy)' : ''}.`,
      `  Tiene hasta el ${formatDay(addDays(serviceEndsOn, EXPORT_DAYS))} para exportar sus datos.`,
    )
    return {
      lines,
      sql: cancelSql({
        organizationId: info.organization_id,
        serviceEndsOn: options.serviceEndsOn,
      }),
    }
  }

  throw new AdminPlanError(`Acción desconocida: ${options.action}`)
}

/** ¿La persona escribió SI? (también "sí", sin importar mayúsculas). */
export function isConfirmation(answer) {
  return ['si', 'sí'].includes(
    String(answer ?? '')
      .trim()
      .toLowerCase(),
  )
}

/** Mensaje final con lo que devolvió private.admin_set_plan o private.admin_cancel_plan. */
export function successMessage(result, businessName) {
  if (result.action === 'plan_cancel') {
    return `Listo: el plan de ${businessName} quedó cancelado. El servicio termina el ${formatDay(result.service_ends_on)}; tiene hasta el ${formatDay(result.export_until)} para exportar sus datos. Quedó registrado en la bitácora del negocio.`
  }
  const paid = result.paid_until ? `, pagado hasta el ${formatDay(result.paid_until)}` : ''
  return `Listo: ${businessName} queda en el plan ${result.plan}${paid}. Quedó registrado en la bitácora del negocio.`
}
