import { localSql } from './local-db'

// Guardián de la seed (globalSetup de Playwright): toma la huella de cada tabla del esquema public y de las
// cuentas de Auth antes de la suite y la compara al final. Si una prueba modificó datos que ya existían o dejó
// algo sin borrar, la corrida falla diciendo qué tabla cambió. Las sesiones y los registros de inicio de sesión
// de Auth no cuentan: iniciar sesión no es modificar datos.

function fingerprint(): Map<string, string> {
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

export default function seedGuard() {
  const before = fingerprint()
  return () => {
    const after = fingerprint()
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
      (name) => before.get(name) !== after.get(name),
    )
    if (changed.length > 0) {
      const detail = changed
        .map(
          (name) =>
            `${name}: filas antes ${before.get(name)?.split(' ')[0] ?? '—'}, después ${after.get(name)?.split(' ')[0] ?? '—'}`,
        )
        .join('; ')
      throw new Error(
        `Las pruebas E2E modificaron datos existentes o dejaron datos sin borrar → ${detail}`,
      )
    }
    console.log(`Seed intacta: ${after.size} tablas con la misma huella que antes de la suite.`)
  }
}
