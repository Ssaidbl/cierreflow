// Plan de un negocio (Plan Fundador y los que vengan): buscar, ver, asignar, renovar y cancelar.
// Solo para el administrador de CierreFlow. Guía paso a paso: docs/OPERACION-PILOTO.md ("Clientes que pagan").
//
// Nunca usa la llave secreta (service_role): ejecuta SQL con la CLI de Supabase y la sesión del administrador
// (`supabase db query`, local por defecto o --remote = el proyecto vinculado). Las funciones que llama
// (private.admin_set_plan, private.admin_cancel_plan y private.admin_find_organizations) no las puede ejecutar
// ningún rol de la API y dejan cada cambio en la bitácora del negocio con autor "CierreFlow".
//
// Uso: pnpm admin:set-plan --ayuda
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'

import {
  AdminPlanError,
  HELP,
  businessSql,
  describeBusiness,
  findSql,
  isConfirmation,
  parseArgs,
  parseQueryOutput,
  planChange,
  searchReport,
  showHint,
  successMessage,
  supabaseQueryArgs,
  targetLabel,
} from './lib/admin-plan.mjs'

const root = resolve(import.meta.dirname, '..')
const supabaseBin = resolve(root, 'node_modules/.bin/supabase')

function query(target, sql, { write = false } = {}) {
  const result = spawnSync(supabaseBin, supabaseQueryArgs({ target, sql, write }), {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 120_000,
  })
  if (result.error) {
    throw new AdminPlanError(
      result.error.code === 'ENOENT'
        ? 'No encontré la CLI de Supabase. Corre `pnpm install` en la carpeta del proyecto.'
        : `No se pudo ejecutar la CLI de Supabase: ${result.error.message}`,
    )
  }
  return parseQueryOutput(result)
}

function ask(prompt) {
  return new Promise((resolveAnswer) => {
    const readline = createInterface({ input: process.stdin, output: process.stdout })
    let answered = false
    readline.question(prompt, (answer) => {
      answered = true
      readline.close()
      resolveAnswer(answer)
    })
    // Sin respuesta (fin de la entrada): no se confirma.
    readline.on('close', () => {
      if (!answered) resolveAnswer('')
    })
  })
}

async function main(argv) {
  const options = parseArgs(argv)
  if (options.action === 'help') {
    console.log(HELP)
    return 0
  }
  console.log(targetLabel(options.target))

  if (options.action === 'search') {
    const rows = query(options.target, findSql(options.search))
    console.log(`\n${searchReport(options.search, rows, options.target)}`)
    return 0
  }

  const [info] = query(options.target, businessSql(options.organizationId))
  if (!info) {
    throw new AdminPlanError(
      `No encontré ningún negocio con el id ${options.organizationId}. Búscalo con --buscar "nombre o correo".`,
    )
  }
  console.log(`\n${describeBusiness(info)}`)
  if (options.action === 'show') {
    console.log(`\n${showHint(info, options.target)}`)
    return 0
  }

  const change = planChange(info, options)
  console.log(`\n${change.lines.join('\n')}`)
  if (!options.yes) {
    const answer = await ask('\n¿Confirmas? Escribe SI para continuar: ')
    // Con la respuesta en un archivo o tubería no hay Enter en la pantalla: se agrega el salto de línea.
    if (!process.stdin.isTTY) process.stdout.write('\n')
    if (!isConfirmation(answer)) {
      console.log('\nNo se hizo ningún cambio.')
      return 1
    }
  }
  const [row] = query(options.target, change.sql, { write: true })
  if (!row?.result) {
    throw new AdminPlanError(
      'La base no devolvió el resultado del cambio. Revisa cómo quedó el negocio con --negocio.',
    )
  }
  console.log(`\n${successMessage(row.result, info.name)}`)
  return 0
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code
  },
  (error) => {
    if (error instanceof AdminPlanError) {
      console.error(`\nNo se pudo: ${error.message}`)
      if (error.showHelp) console.error(`\n${HELP}`)
    } else {
      console.error(error)
    }
    process.exitCode = 1
  },
)
