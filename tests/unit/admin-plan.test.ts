import { describe, expect, it } from 'vitest'

import {
  AdminPlanError,
  addDays,
  addOneMonth,
  businessSql,
  cancelSql,
  cleanErrorMessage,
  describeBusiness,
  findSql,
  formatDay,
  isCalendarDate,
  isConfirmation,
  parseArgs,
  parseQueryOutput,
  planChange,
  searchReport,
  setPlanSql,
  sqlLiteral,
  successMessage,
  supabaseQueryArgs,
  type BusinessInfo,
} from '../../scripts/lib/admin-plan.mjs'

// `pnpm admin:set-plan` (scripts/admin-set-plan.mjs): la lógica pura. La ejecución real contra Supabase local
// está en tests/integration/db/admin-set-plan.test.ts.

const ID = '426fb383-184f-4611-aec8-a61043bd9713'

function errorOf(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(AdminPlanError)
    return (error as Error).message
  }
  throw new Error('No lanzó ningún error')
}

const business = (partial: Partial<BusinessInfo> = {}): BusinessInfo => ({
  organization_id: ID,
  name: 'Hojalatería Demo',
  owner_email: 'duena@example.com',
  plan_name: 'Gratis',
  plan_code: 'free',
  price_monthly: 0,
  status: 'active',
  paid_until: null,
  terms_accepted: true,
  today: '2026-11-19',
  plans: [
    { code: 'free', name: 'Gratis', price_monthly: 0 },
    { code: 'fundador', name: 'Fundador', price_monthly: 699 },
  ],
  ...partial,
})

const fundador = (partial: Partial<BusinessInfo> = {}) =>
  business({ plan_name: 'Fundador', plan_code: 'fundador', price_monthly: 699, ...partial })

describe('opciones', () => {
  it('buscar, ver, asignar, renovar y cancelar', () => {
    expect(parseArgs(['--produccion', '--buscar', ' Taller '])).toEqual({
      action: 'search',
      target: 'remote',
      search: 'Taller',
      yes: false,
    })
    expect(parseArgs(['--local', '--negocio', ID.toUpperCase()])).toEqual({
      action: 'show',
      target: 'local',
      organizationId: ID,
      yes: false,
    })
    expect(
      parseArgs([
        '--produccion',
        '--negocio',
        ID,
        '--plan',
        'Fundador',
        '--pagado-hasta',
        '2026-12-19',
        '--referencia',
        'Transferencia folio 1234',
      ]),
    ).toEqual({
      action: 'assign',
      target: 'remote',
      organizationId: ID,
      planCode: 'fundador',
      paidUntil: '2026-12-19',
      reference: 'Transferencia folio 1234',
      yes: false,
    })
    expect(parseArgs(['--local', `--negocio=${ID}`, '--renovar', '--si'])).toEqual({
      action: 'renew',
      target: 'local',
      organizationId: ID,
      reference: null,
      yes: true,
    })
    expect(parseArgs(['--', '--produccion', '--negocio', ID, '--cancelar'])).toEqual({
      action: 'cancel',
      target: 'remote',
      organizationId: ID,
      serviceEndsOn: null,
      yes: false,
    })
    expect(
      parseArgs(['--produccion', '--negocio', ID, '--cancelar', '--termina', '2026-11-25']),
    ).toMatchObject({ action: 'cancel', serviceEndsOn: '2026-11-25' })
    expect(parseArgs(['--ayuda'])).toEqual({ action: 'help' })
    expect(parseArgs(['--produccion', '--buscar', 'x', '--ayuda'])).toEqual({ action: 'help' })
    expect(parseArgs(['--help'])).toEqual({ action: 'help' })
  })

  it('exactamente un destino: --produccion o --local', () => {
    expect(errorOf(() => parseArgs(['--buscar', 'Taller']))).toMatch(
      /^Indica en qué base trabajar: --produccion/,
    )
    expect(errorOf(() => parseArgs(['--produccion', '--local', '--buscar', 'x']))).toBe(
      'Usa --produccion o --local, no los dos.',
    )
  })

  it('opciones desconocidas, repetidas, sin valor o sueltas: error y ayuda', () => {
    const unknown = (() => {
      try {
        parseArgs(['--local', '--negocio', ID, '--borrar'])
      } catch (error) {
        return error as AdminPlanError
      }
    })()
    expect(unknown?.message).toBe('No conozco la opción --borrar.')
    expect(unknown?.showHelp).toBe(true)
    expect(errorOf(() => parseArgs(['--local', '--buscar', 'a', '--buscar', 'b']))).toBe(
      'La opción --buscar está repetida.',
    )
    expect(errorOf(() => parseArgs(['--local', '--negocio']))).toBe('Falta el valor de --negocio.')
    expect(errorOf(() => parseArgs(['--local', '--negocio', '--renovar']))).toBe(
      'Falta el valor de --negocio.',
    )
    expect(errorOf(() => parseArgs(['--local', '--renovar=si']))).toBe('--renovar no lleva valor.')
    expect(errorOf(() => parseArgs(['--local', 'Taller']))).toMatch(/^No entiendo "Taller"/)
  })

  it('valida el id, el plan, las fechas, la referencia y la búsqueda', () => {
    expect(errorOf(() => parseArgs(['--local', '--negocio', '426fb383']))).toMatch(
      /no es un id de negocio/,
    )
    expect(errorOf(() => parseArgs(['--local', '--negocio', `${ID}'; drop table x; --`]))).toMatch(
      /no es un id de negocio/,
    )
    expect(errorOf(() => parseArgs(['--local', '--negocio', ID, '--plan', "oro' or 1=1"]))).toMatch(
      /no es una clave de plan/,
    )
    expect(errorOf(() => parseArgs(['--local', '--negocio', ID, '--plan', 'x']))).toMatch(
      /no es una clave de plan/,
    )
    for (const date of ['2027-02-29', '2026-13-01', '19/12/2026', '2026-12-19T00:00', '']) {
      expect(
        errorOf(() =>
          parseArgs(['--local', '--negocio', ID, '--plan', 'fundador', '--pagado-hasta', date]),
        ),
      ).toMatch(/^La fecha de --pagado-hasta debe ser un día que exista/)
    }
    expect(
      errorOf(() =>
        parseArgs(['--local', '--negocio', ID, '--cancelar', '--termina', '2026-11-31']),
      ),
    ).toMatch(/^La fecha de --termina debe ser un día que exista/)
    expect(
      errorOf(() =>
        parseArgs(['--local', '--negocio', ID, '--renovar', '--referencia', 'x'.repeat(201)]),
      ),
    ).toBe('La referencia tiene máximo 200 caracteres.')
    expect(
      parseArgs(['--local', '--negocio', ID, '--renovar', '--referencia', 'x'.repeat(200)]),
    ).toMatchObject({ reference: 'x'.repeat(200) })
    expect(
      errorOf(() => parseArgs(['--local', '--negocio', ID, '--renovar', '--referencia', 'a\nb'])),
    ).toMatch(/caracteres no permitidos/)
    expect(errorOf(() => parseArgs(['--local', '--buscar', 'x'.repeat(101)]))).toBe(
      'La búsqueda tiene máximo 100 caracteres.',
    )
    expect(errorOf(() => parseArgs(['--local', '--buscar', '   ']))).toMatch(/^Escribe qué buscar/)
  })

  it('combinaciones que no van juntas', () => {
    const base = ['--local', '--negocio', ID]
    expect(errorOf(() => parseArgs([...base, '--renovar', '--cancelar']))).toBe(
      'Usa solo una de estas opciones: --plan, --renovar o --cancelar.',
    )
    expect(errorOf(() => parseArgs([...base, '--pagado-hasta', '2026-12-19']))).toBe(
      '--pagado-hasta va junto con --plan.',
    )
    expect(
      errorOf(() => parseArgs([...base, '--renovar', '--pagado-hasta', '2026-12-19'])),
    ).toMatch(/^Con --renovar la fecha se calcula sola/)
    expect(errorOf(() => parseArgs([...base, '--cancelar', '--referencia', 'x']))).toBe(
      '--referencia va junto con --plan o --renovar.',
    )
    expect(errorOf(() => parseArgs([...base, '--termina', '2026-11-25']))).toBe(
      '--termina va junto con --cancelar.',
    )
    expect(errorOf(() => parseArgs([...base, '--renovar', '--termina', '2026-11-25']))).toBe(
      '--termina va junto con --cancelar.',
    )
    expect(errorOf(() => parseArgs(['--local', '--buscar', 'x', '--cancelar']))).toMatch(
      /^--buscar solo busca/,
    )
    expect(errorOf(() => parseArgs(['--local', '--buscar', 'x', '--negocio', ID]))).toBe(
      'Usa --buscar o --negocio, no los dos.',
    )
    expect(errorOf(() => parseArgs(['--local']))).toMatch(/^Indica el negocio/)
  })
})

describe('SQL', () => {
  it('un solo punto para los textos: comillas simples dobladas', () => {
    expect(sqlLiteral("O'Higgins")).toBe("'O''Higgins'")
    expect(sqlLiteral("'; drop table public.plans; --")).toBe("'''; drop table public.plans; --'")
    expect(sqlLiteral('sin comillas')).toBe("'sin comillas'")
    expect(sqlLiteral('\\')).toBe("'\\'")
    expect(sqlLiteral(null)).toBe('null')
    expect(() => sqlLiteral('a\u0000b')).toThrow(AdminPlanError)
  })

  it('arma las llamadas a las funciones del administrador', () => {
    expect(
      setPlanSql({
        organizationId: ID,
        planCode: 'fundador',
        paidUntil: '2026-12-19',
        reference: "Folio 'A'",
      }),
    ).toBe(
      `select private.admin_set_plan('${ID}'::uuid, 'fundador', '2026-12-19'::date, 'Folio ''A''') as result`,
    )
    expect(
      setPlanSql({ organizationId: ID, planCode: 'free', paidUntil: null, reference: null }),
    ).toBe(`select private.admin_set_plan('${ID}'::uuid, 'free', null, null) as result`)
    expect(cancelSql({ organizationId: ID, serviceEndsOn: null })).toBe(
      `select private.admin_cancel_plan('${ID}'::uuid) as result`,
    )
    expect(cancelSql({ organizationId: ID, serviceEndsOn: '2026-11-25' })).toBe(
      `select private.admin_cancel_plan('${ID}'::uuid, '2026-11-25'::date) as result`,
    )
    expect(findSql("Taller d'Ana")).toContain("private.admin_find_organizations('Taller d''Ana')")
    expect(businessSql(ID)).toContain(`where f.organization_id = '${ID}'::uuid`)
  })

  it('lecturas de solo lectura; escrituras en producción con --yes (ya confirmó aquí)', () => {
    expect(supabaseQueryArgs({ target: 'remote', sql: 'select 1' })).toEqual([
      'db',
      'query',
      '--remote',
      '--output-format',
      'json',
      '--agent',
      'no',
      '--read-only',
      'select 1',
    ])
    expect(supabaseQueryArgs({ target: 'remote', sql: 'select 1', write: true })).toEqual([
      'db',
      'query',
      '--remote',
      '--output-format',
      'json',
      '--agent',
      'no',
      '--yes',
      'select 1',
    ])
    expect(supabaseQueryArgs({ target: 'local', sql: 'select 1', write: true })).toEqual([
      'db',
      'query',
      '--output-format',
      'json',
      '--agent',
      'no',
      'select 1',
    ])
  })

  it('lee la respuesta de la CLI y deja el error de la base en limpio', () => {
    expect(
      parseQueryOutput({ stdout: '[\n  {\n    "x": 1\n  }\n]\n', stderr: '', status: 0 }),
    ).toEqual([{ x: 1 }])
    // Formato real de `supabase db query --output-format json --agent no` (CLI 3.2.0) cuando la base rechaza.
    const failed = JSON.stringify({
      target: { kind: 'local', host: '127.0.0.1', port: 54322 },
      _tag: 'Error',
      error: {
        code: 'DbQueryExecError',
        message: 'failed to execute query: error: El plan de este negocio ya está cancelado.',
      },
    })
    expect(
      errorOf(() => parseQueryOutput({ stdout: failed, stderr: 'Target: local', status: 1 })),
    ).toBe('El plan de este negocio ya está cancelado.')
    const other = JSON.stringify({
      _tag: 'Error',
      error: { code: 'NotLinked', message: 'Project not linked', suggestion: 'Run supabase link' },
    })
    expect(errorOf(() => parseQueryOutput({ stdout: other, stderr: '', status: 1 }))).toBe(
      'Project not linked\nRun supabase link',
    )
    expect(errorOf(() => parseQueryOutput({ stdout: '', stderr: 'boom', status: 1 }))).toBe(
      'La CLI de Supabase no respondió como se esperaba.\nboom',
    )
    expect(cleanErrorMessage('failed to execute query: ERROR: algo')).toBe('algo')

    // Producción: la CLI usa la API de Supabase y el error llega así (forma real, comprobada el 2026-11-19 con un
    // `select 1/0` de solo lectura).
    const remote = JSON.stringify({
      target: { kind: 'linked', project_ref: 'abcdefghijklmnopqrst', environment: 'production' },
      _tag: 'Error',
      error: {
        code: 'DbQueryUnexpectedStatusError',
        message:
          'unexpected status 400: {"message":"Failed to run sql query: ERROR:  P0001: La fecha \\"pagado hasta\\" (2028-12-19) está a más de 13 meses. Revisa que el año sea correcto.\\nCONTEXT:  PL/pgSQL function private.admin_set_plan(uuid,text,date,text) line 40 at RAISE\\n"}',
      },
    })
    expect(errorOf(() => parseQueryOutput({ stdout: remote, stderr: '', status: 1 }))).toBe(
      'La fecha "pagado hasta" (2028-12-19) está a más de 13 meses. Revisa que el año sea correcto.',
    )
    expect(
      cleanErrorMessage(
        'unexpected status 400: {"message":"Failed to run sql query: ERROR:  22012: division by zero\\n"}',
      ),
    ).toBe('division by zero')
  })
})

describe('fechas', () => {
  it('días reales AAAA-MM-DD', () => {
    expect(isCalendarDate('2028-02-29')).toBe(true)
    expect(isCalendarDate('2027-02-29')).toBe(false)
    expect(isCalendarDate('2026-04-31')).toBe(false)
    expect(isCalendarDate('2026-1-5')).toBe(false)
  })

  it('renovar = el mismo día del mes siguiente, o el último día si no existe', () => {
    expect(addOneMonth('2026-12-19')).toBe('2027-01-19')
    expect(addOneMonth('2027-01-31')).toBe('2027-02-28')
    expect(addOneMonth('2028-01-31')).toBe('2028-02-29')
    expect(addOneMonth('2027-03-31')).toBe('2027-04-30')
    expect(addOneMonth('2026-12-31')).toBe('2027-01-31')
    expect(addDays('2026-12-19', 30)).toBe('2027-01-18')
  })

  it('en español, sin recorrer el día', () => {
    expect(formatDay('2026-12-19')).toBe('19 de diciembre de 2026')
    expect(formatDay('2027-01-01')).toBe('1 de enero de 2027')
    expect(formatDay(null)).toBe('—')
  })
})

describe('qué va a cambiar', () => {
  it('asignar el Plan Fundador', () => {
    const change = planChange(business(), {
      action: 'assign',
      target: 'remote',
      organizationId: ID,
      planCode: 'fundador',
      paidUntil: '2026-12-19',
      reference: 'Transferencia folio 1234',
      yes: false,
    })
    expect(change.lines).toEqual([
      'Cambio:',
      '  Plan: Gratis → Fundador',
      '  Pagado hasta: — → 19 de diciembre de 2026',
      '  Referencia del pago: Transferencia folio 1234',
    ])
    expect(change.sql).toBe(
      `select private.admin_set_plan('${ID}'::uuid, 'fundador', '2026-12-19'::date, 'Transferencia folio 1234') as result`,
    )
  })

  it('avisa antes de preguntar: plan inexistente, sin fecha, fecha pasada o sin términos aceptados', () => {
    const assign = (paidUntil: string | null, info = business(), planCode = 'fundador') =>
      errorOf(() =>
        planChange(info, {
          action: 'assign',
          target: 'local',
          organizationId: ID,
          planCode,
          paidUntil,
          reference: null,
          yes: true,
        }),
      )
    expect(assign('2026-12-19', business(), 'oro')).toBe(
      'No existe el plan "oro". Planes disponibles: free, fundador.',
    )
    expect(assign(null)).toMatch(/^El plan Fundador tiene cobro: indica hasta qué día/)
    expect(assign('2026-12-19', fundador(), 'free')).toBe(
      'El plan Gratis no tiene cobro: quita --pagado-hasta.',
    )
    expect(assign('2026-11-18')).toBe(
      'La fecha de --pagado-hasta (18 de noviembre de 2026) ya pasó: hoy es 19 de noviembre de 2026. Revisa la fecha.',
    )
    expect(assign('2026-12-19', business({ terms_accepted: false }))).toBe(
      'El propietario de este negocio (duena@example.com) todavía no acepta los Términos y condiciones vigentes. Pídele que entre a CierreFlow y los acepte; después repite el comando.',
    )
  })

  it('renovar: un mes más del mismo plan', () => {
    const renew = (info: BusinessInfo) =>
      planChange(info, {
        action: 'renew',
        target: 'local',
        organizationId: ID,
        reference: null,
        yes: true,
      })
    const change = renew(fundador({ paid_until: '2027-01-31', today: '2027-01-30' }))
    expect(change.lines).toEqual([
      'Cambio:',
      '  Plan: Fundador (sin cambio)',
      '  Pagado hasta: 31 de enero de 2027 → 28 de febrero de 2027',
    ])
    expect(change.sql).toContain(`'fundador', '2027-02-28'::date, null)`)
    // Pagó tarde: los meses van seguidos y el aviso de vencido deja de mostrarse.
    expect(renew(fundador({ paid_until: '2026-11-15' })).lines).toContain(
      '  Pagado hasta: 15 de noviembre de 2026 → 15 de diciembre de 2026',
    )
    expect(errorOf(() => renew(business()))).toMatch(
      /^Este negocio no tiene fecha de "pagado hasta" \(plan Gratis\): no hay pago que renovar. Para asignarle un plan usa --plan fundador --pagado-hasta/,
    )
    expect(errorOf(() => renew(fundador({ paid_until: '2026-09-30' })))).toBe(
      'Renovar un mes lo deja pagado hasta el 30 de octubre de 2026, que ya pasó. Usa --plan fundador --pagado-hasta AAAA-MM-DD con el último día que cubre su pago.',
    )
    expect(
      errorOf(() => renew(fundador({ paid_until: '2026-12-19', terms_accepted: false }))),
    ).toMatch(/todavía no acepta los Términos y condiciones vigentes/)
  })

  it('cancelar: termina en "pagado hasta" o el día de --termina, y 30 días para exportar', () => {
    const cancel = (info: BusinessInfo, serviceEndsOn: string | null = null) =>
      planChange(info, {
        action: 'cancel',
        target: 'local',
        organizationId: ID,
        serviceEndsOn,
        yes: true,
      })
    expect(cancel(fundador({ paid_until: '2026-12-19' })).lines).toEqual([
      'Cambio:',
      '  Estado: activo → cancelado',
      '  El servicio termina el 19 de diciembre de 2026.',
      '  Tiene hasta el 18 de enero de 2027 para exportar sus datos.',
    ])
    // A petición del cliente, el servicio puede terminar antes del último día pagado (sin reembolso).
    const early = cancel(fundador({ paid_until: '2026-12-19' }), '2026-11-19')
    expect(early.lines).toEqual([
      'Cambio:',
      '  Estado: activo → cancelado',
      '  Pagado hasta: 19 de diciembre de 2026 → 19 de noviembre de 2026',
      '  El servicio termina el 19 de noviembre de 2026 (hoy).',
      '  Tiene hasta el 19 de diciembre de 2026 para exportar sus datos.',
    ])
    expect(early.sql).toBe(
      `select private.admin_cancel_plan('${ID}'::uuid, '2026-11-19'::date) as result`,
    )
    expect(cancel(business()).lines).toContain(
      '  El servicio termina el 19 de noviembre de 2026 (hoy).',
    )
    for (const day of ['2026-11-18', '2026-12-20']) {
      expect(errorOf(() => cancel(fundador({ paid_until: '2026-12-19' }), day))).toBe(
        'Con --termina, el servicio puede terminar entre hoy (19 de noviembre de 2026) y su último día pagado (19 de diciembre de 2026).',
      )
    }
    expect(errorOf(() => cancel(fundador({ status: 'canceled' })))).toBe(
      'El plan de este negocio ya está cancelado.',
    )
  })

  it('cancelar por falta de pago: el servicio termina hoy y los 30 días para exportar cuentan desde mañana', () => {
    const cancel = (serviceEndsOn: string | null = null) =>
      planChange(fundador({ paid_until: '2026-11-04' }), {
        action: 'cancel',
        target: 'local',
        organizationId: ID,
        serviceEndsOn,
        yes: true,
      })
    expect(cancel().lines).toEqual([
      'Cambio:',
      '  Estado: pago vencido → cancelado',
      '  Su pago venció el 4 de noviembre de 2026: el servicio termina hoy ("pagado hasta" no cambia).',
      '  El servicio termina el 19 de noviembre de 2026 (hoy).',
      '  Tiene hasta el 19 de diciembre de 2026 para exportar sus datos.',
    ])
    expect(errorOf(() => cancel('2026-11-20'))).toBe(
      'Con --termina, el servicio puede terminar entre hoy (19 de noviembre de 2026) y su último día pagado (19 de noviembre de 2026).',
    )
  })
})

describe('mensajes', () => {
  it('el negocio, con su estado (vencido si pasó "pagado hasta")', () => {
    expect(describeBusiness(fundador({ paid_until: '2026-11-18' }))).toBe(
      [
        'Negocio: Hojalatería Demo',
        `  Id: ${ID}`,
        '  Propietario: duena@example.com',
        '  Plan: Fundador (pago vencido)',
        '  Pagado hasta: 18 de noviembre de 2026',
        '  El propietario aceptó los Términos y condiciones vigentes: Sí',
      ].join('\n'),
    )
  })

  it('resultado de la búsqueda', () => {
    const report = searchReport(
      'Hoja',
      [
        {
          organization_id: ID,
          name: 'Hojalatería Demo',
          owner_email: 'duena@example.com',
          plan_name: 'Gratis',
          status: 'active',
          paid_until: null,
          terms_accepted: false,
          created_at: '2026-11-19T05:30:00Z',
          today: '2026-11-19',
        },
      ],
      'remote',
    )
    expect(report).toContain('Encontré 1 negocio con "Hoja":')
    expect(report).toContain('Aceptó los términos vigentes: No · Creado el 18 de noviembre de 2026')
    expect(report).toContain('pnpm admin:set-plan --produccion --negocio <id>')
    expect(searchReport('zzz', [], 'local')).toMatch(/^No encontré negocios con "zzz"/)
  })

  it('confirmar solo con SI', () => {
    expect(isConfirmation('SI')).toBe(true)
    expect(isConfirmation(' sí ')).toBe(true)
    expect(isConfirmation('s')).toBe(false)
    expect(isConfirmation('')).toBe(false)
    expect(isConfirmation(null)).toBe(false)
  })

  it('mensajes finales', () => {
    expect(
      successMessage(
        {
          organization_id: ID,
          action: 'plan_assign',
          plan: 'Fundador',
          status: 'active',
          paid_until: '2026-12-19',
        },
        'Hojalatería Demo',
      ),
    ).toBe(
      'Listo: Hojalatería Demo queda en el plan Fundador, pagado hasta el 19 de diciembre de 2026. Quedó registrado en la bitácora del negocio.',
    )
    expect(
      successMessage(
        { organization_id: ID, action: 'plan_assign', plan: 'Gratis', paid_until: null },
        'Hojalatería Demo',
      ),
    ).toBe(
      'Listo: Hojalatería Demo queda en el plan Gratis. Quedó registrado en la bitácora del negocio.',
    )
    expect(
      successMessage(
        {
          organization_id: ID,
          action: 'plan_cancel',
          plan: 'Fundador',
          service_ends_on: '2026-12-19',
          export_until: '2027-01-18',
        },
        'Hojalatería Demo',
      ),
    ).toBe(
      'Listo: el plan de Hojalatería Demo quedó cancelado. El servicio termina el 19 de diciembre de 2026; tiene hasta el 18 de enero de 2027 para exportar sus datos. Quedó registrado en la bitácora del negocio.',
    )
  })
})
