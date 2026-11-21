// `pnpm admin:set-plan` de verdad contra Supabase LOCAL: el script ejecuta `supabase db query` (la CLI con la
// sesión del administrador, nunca la llave secreta) y las funciones private.admin_*. Cada prueba usa negocios
// temporales que se borran al final. Requiere `pnpm db:start` y la seed (`pnpm db:reset`).
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createConfirmedUser, deleteUser, localSql } from '../../e2e/support/local-db'

const root = resolve(import.meta.dirname, '../../..')
const script = resolve(root, 'scripts/admin-set-plan.mjs')
const RUN = randomUUID().slice(0, 8)
const TIMEOUT = 60_000

const literal = (value: string) => `'${value.replaceAll("'", "''")}'`
const longDay = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'UTC' })
/** "19 de diciembre de 2026" (como lo escribe el script), calculado aparte. */
const spanish = (day: string) => longDay.format(new Date(`${day}T00:00:00Z`))
/** Fechas calculadas por Postgres (otro cálculo, independiente del script). */
const sqlDay = (expression: string) => localSql(`select (${expression})::date::text`)

type Business = { userId: string; organizationId: string; name: string; email: string }
const createdUsers: string[] = []

/** Negocio nuevo con su dueña; sus términos aceptados (o no) se registran como postgres. */
function temporaryBusiness(label: string, { acceptTerms }: { acceptTerms: boolean }): Business {
  const email = `admin-plan.${RUN}.${createdUsers.length}@example.com`
  const name = `Hojalatería ${label} ${RUN}`
  const userId = createConfirmedUser(email, 'CierreFlow-Demo-2026', 'Dueña Plan (prueba)', {
    acceptTerms: false,
  })
  createdUsers.push(userId)
  if (acceptTerms) {
    localSql(`insert into public.terms_acceptances (user_id, terms_version)
      select ${literal(userId)}, max(v.version) from public.terms_versions v;`)
  }
  const organizationId =
    localSql(`
    select set_config('request.jwt.claims', json_build_object('sub', ${literal(userId)}, 'role', 'authenticated')::text, false);
    select public.create_organization(${literal(name)});`)
      .split('\n')
      .at(-1) ?? ''
  expect(organizationId).toMatch(/^[0-9a-f-]{36}$/)
  return { userId, organizationId, name, email }
}

function run(args: string[], input = '') {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    encoding: 'utf8',
    input,
    timeout: TIMEOUT,
  })
  return { code: result.status, stdout: result.stdout, stderr: result.stderr }
}

function subscription(organizationId: string): string {
  return localSql(`select concat_ws('|', p.code, s.status, coalesce(s.paid_until::text, '-'),
      coalesce(s.provider, '-'), coalesce(s.provider_reference, '-'),
      coalesce(to_char(s.cancel_at at time zone 'America/Mexico_City', 'YYYY-MM-DD HH24:MI'), '-'))
    from public.organization_subscriptions s join public.plans p on p.id = s.plan_id
    where s.organization_id = ${literal(organizationId)}`)
}

/** Entradas de la bitácora sobre el plan (sin la de cuando se creó el negocio). */
function planLog(organizationId: string): string[] {
  return localSql(`select concat_ws('|', action, coalesce(actor_label, '-'), coalesce(actor_id::text, '-'),
      subject_label, changes::text)
    from public.audit_logs
    where organization_id = ${literal(organizationId)} and table_name = 'organization_subscriptions'
      and action <> 'insert'
    order by id`)
    .split('\n')
    .filter(Boolean)
}

let today = ''
let paidUntil = ''
let renewed = ''
let paying: Business
let withoutTerms: Business
let other: Business

beforeAll(() => {
  today = sqlDay(`now() at time zone 'America/Mexico_City'`)
  paidUntil = sqlDay(`${literal(today)}::date + 30`)
  renewed = sqlDay(`${literal(paidUntil)}::date + interval '1 month'`)
  paying = temporaryBusiness('Pagando', { acceptTerms: true })
  withoutTerms = temporaryBusiness('Sin términos', { acceptTerms: false })
  other = temporaryBusiness('Otra', { acceptTerms: true })
})

afterAll(() => {
  for (const userId of createdUsers) deleteUser(userId)
  expect(
    localSql(`select count(*) from auth.users where email like ${literal(`admin-plan.${RUN}.%`)}`),
  ).toBe('0')
})

describe('pnpm admin:set-plan --local', () => {
  it(
    'busca y muestra el negocio sin cambiar nada',
    () => {
      const search = run(['--local', '--buscar', `Pagando ${RUN}`])
      expect(search.code).toBe(0)
      expect(search.stdout).toContain('Base de datos: local')
      expect(search.stdout).toContain(`Encontré 1 negocio con "Pagando ${RUN}":`)
      expect(search.stdout).toContain(`Id: ${paying.organizationId}`)
      expect(search.stdout).toContain(`Propietario: ${paying.email}`)

      const show = run(['--local', '--negocio', paying.organizationId])
      expect(show.code).toBe(0)
      expect(show.stdout).toContain(`Negocio: ${paying.name}`)
      expect(show.stdout).toContain('Plan: Gratis (activo)')
      expect(show.stdout).toContain('El propietario aceptó los Términos y condiciones vigentes: Sí')
      expect(planLog(paying.organizationId)).toEqual([])
    },
    TIMEOUT,
  )

  it(
    'sin escribir SI no cambia nada',
    () => {
      const result = run(
        [
          '--local',
          '--negocio',
          paying.organizationId,
          '--plan',
          'fundador',
          '--pagado-hasta',
          paidUntil,
        ],
        'no\n',
      )
      expect(result.code).toBe(1)
      expect(result.stdout).toContain('Plan: Gratis → Fundador')
      expect(result.stdout).toContain(`Pagado hasta: — → ${spanish(paidUntil)}`)
      expect(result.stdout).toContain('¿Confirmas? Escribe SI para continuar:')
      expect(result.stdout).toContain('No se hizo ningún cambio.')
      expect(subscription(paying.organizationId)).toBe('free|active|-|-|-|-')
      expect(planLog(paying.organizationId)).toEqual([])
    },
    TIMEOUT,
  )

  it(
    'el mensaje de la base llega limpio y en español (fecha a más de 13 meses)',
    () => {
      const far = sqlDay(`${literal(today)}::date + 401`)
      const result = run([
        '--local',
        '--negocio',
        paying.organizationId,
        '--plan',
        'fundador',
        '--pagado-hasta',
        far,
        '--si',
      ])
      expect(result.code).toBe(1)
      expect(result.stderr).toContain(
        `No se pudo: La fecha "pagado hasta" (${far}) está a más de 13 meses. Revisa que el año sea correcto.`,
      )
      expect(result.stderr).not.toContain('failed to execute query')
      expect(subscription(paying.organizationId)).toBe('free|active|-|-|-|-')
      expect(planLog(paying.organizationId)).toEqual([])
    },
    TIMEOUT,
  )

  it(
    'asigna el Plan Fundador con UNA entrada en la bitácora, de "CierreFlow"',
    () => {
      const result = run([
        '--local',
        '--negocio',
        paying.organizationId,
        '--plan',
        'fundador',
        '--pagado-hasta',
        paidUntil,
        '--referencia',
        "Transferencia folio 1234 (O'Brien)",
        '--si',
      ])
      expect(result.stderr).toBe('')
      expect(result.code).toBe(0)
      expect(result.stdout).toContain(
        `Listo: ${paying.name} queda en el plan Fundador, pagado hasta el ${spanish(paidUntil)}. Quedó registrado en la bitácora del negocio.`,
      )
      expect(subscription(paying.organizationId)).toBe(
        `fundador|active|${paidUntil}|manual|Transferencia folio 1234 (O'Brien)|-`,
      )
      expect(planLog(paying.organizationId)).toEqual([
        `plan_assign|CierreFlow|-|Fundador|{"plan": ["Gratis", "Fundador"], "status": ["active", "active"], "paid_until": [null, "${paidUntil}"]}`,
      ])
    },
    TIMEOUT,
  )

  it(
    'renueva: un mes más del mismo plan',
    () => {
      const result = run([
        '--local',
        '--negocio',
        paying.organizationId,
        '--renovar',
        '--referencia',
        'Transferencia folio 5678',
        '--si',
      ])
      expect(result.code).toBe(0)
      expect(result.stdout).toContain('Plan: Fundador (sin cambio)')
      expect(result.stdout).toContain(`Pagado hasta: ${spanish(paidUntil)} → ${spanish(renewed)}`)
      expect(result.stdout).toContain(
        `Listo: ${paying.name} queda en el plan Fundador, pagado hasta el ${spanish(renewed)}.`,
      )
      expect(subscription(paying.organizationId)).toBe(
        `fundador|active|${renewed}|manual|Transferencia folio 5678|-`,
      )
      const log = planLog(paying.organizationId)
      expect(log).toHaveLength(2)
      expect(log[1]).toBe(
        `plan_renew|CierreFlow|-|Fundador|{"plan": ["Fundador", "Fundador"], "status": ["active", "active"], "paid_until": ["${paidUntil}", "${renewed}"]}`,
      )
    },
    TIMEOUT,
  )

  it(
    'cancela con --termina hoy (el cliente pide terminar antes): el servicio termina hoy y hay 30 días para exportar',
    () => {
      const exportUntil = sqlDay(`${literal(today)}::date + 30`)
      const result = run([
        '--local',
        '--negocio',
        paying.organizationId,
        '--cancelar',
        '--termina',
        today,
        '--si',
      ])
      expect(result.code).toBe(0)
      expect(result.stdout).toContain(`Pagado hasta: ${spanish(renewed)} → ${spanish(today)}`)
      expect(result.stdout).toContain(`El servicio termina el ${spanish(today)} (hoy).`)
      expect(result.stdout).toContain(
        `Listo: el plan de ${paying.name} quedó cancelado. El servicio termina el ${spanish(today)}; tiene hasta el ${spanish(exportUntil)} para exportar sus datos.`,
      )
      const tomorrow = sqlDay(`${literal(today)}::date + 1`)
      expect(subscription(paying.organizationId)).toBe(
        `fundador|canceled|${today}|manual|Transferencia folio 5678|${tomorrow} 00:00`,
      )
      const log = planLog(paying.organizationId)
      expect(log).toHaveLength(3)
      expect(log[2]).toBe(
        `plan_cancel|CierreFlow|-|Fundador|{"status": ["active", "canceled"], "paid_until": ["${renewed}", "${today}"], "service_ends_on": [null, "${today}"]}`,
      )

      const again = run(['--local', '--negocio', paying.organizationId, '--cancelar', '--si'])
      expect(again.code).toBe(1)
      expect(again.stderr).toContain('No se pudo: El plan de este negocio ya está cancelado.')
      expect(planLog(paying.organizationId)).toHaveLength(3)
    },
    TIMEOUT,
  )

  it(
    'cancela sin --termina: el servicio sigue hasta "pagado hasta"',
    () => {
      expect(
        run([
          '--local',
          '--negocio',
          other.organizationId,
          '--plan',
          'fundador',
          '--pagado-hasta',
          paidUntil,
          '--si',
        ]).code,
      ).toBe(0)
      const exportUntil = sqlDay(`${literal(paidUntil)}::date + 30`)
      const result = run(['--local', '--negocio', other.organizationId, '--cancelar', '--si'])
      expect(result.code).toBe(0)
      expect(result.stdout).toContain(
        `Listo: el plan de ${other.name} quedó cancelado. El servicio termina el ${spanish(paidUntil)}; tiene hasta el ${spanish(exportUntil)} para exportar sus datos.`,
      )
      const nextDay = sqlDay(`${literal(paidUntil)}::date + 1`)
      expect(subscription(other.organizationId)).toBe(
        `fundador|canceled|${paidUntil}|manual|-|${nextDay} 00:00`,
      )
      expect(planLog(other.organizationId).map((entry) => entry.split('|')[0])).toEqual([
        'plan_assign',
        'plan_cancel',
      ])
    },
    TIMEOUT,
  )

  it(
    'rechaza si el propietario no ha aceptado los términos vigentes (código 1, mensaje en español)',
    () => {
      const result = run([
        '--local',
        '--negocio',
        withoutTerms.organizationId,
        '--plan',
        'fundador',
        '--pagado-hasta',
        paidUntil,
        '--si',
      ])
      expect(result.code).toBe(1)
      expect(result.stdout).toContain(
        'El propietario aceptó los Términos y condiciones vigentes: No',
      )
      expect(result.stderr).toContain(
        `No se pudo: El propietario de este negocio (${withoutTerms.email}) todavía no acepta los Términos y condiciones vigentes. Pídele que entre a CierreFlow y los acepte; después repite el comando.`,
      )
      expect(subscription(withoutTerms.organizationId)).toBe('free|active|-|-|-|-')
      expect(planLog(withoutTerms.organizationId)).toEqual([])
    },
    TIMEOUT,
  )

  it(
    'opciones inválidas: error antes de tocar la base',
    () => {
      const result = run(['--local', '--negocio', paying.organizationId, '--termina', today])
      expect(result.code).toBe(1)
      expect(result.stderr).toContain('No se pudo: --termina va junto con --cancelar.')
      expect(result.stdout).toBe('')
      const noTarget = run(['--negocio', paying.organizationId])
      expect(noTarget.code).toBe(1)
      expect(noTarget.stderr).toContain('Indica en qué base trabajar')
    },
    TIMEOUT,
  )
})
