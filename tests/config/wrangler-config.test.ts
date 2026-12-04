import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Workers Logs sin datos personales (docs/MONITORING.md §2.3): sin "invocation logs" (IP, cabeceras y URL de
// cada petición) y sin query string.
const raw = readFileSync(resolve(import.meta.dirname, '../../wrangler.jsonc'), 'utf8')
// JSONC → JSON: comentarios de línea fuera de cadenas y comas finales.
const json = raw
  .split('\n')
  .map((line) => line.replace(/^(\s*)\/\/.*$/, '$1'))
  .join('\n')
  .replace(/,(\s*[}\]])/g, '$1')
const config = JSON.parse(json) as {
  ratelimits?: unknown
  durable_objects?: { bindings?: { name?: string; class_name?: string; script_name?: string }[] }
  migrations?: { tag?: string; new_sqlite_classes?: string[]; new_classes?: string[] }[]
  observability?: {
    enabled?: boolean
    redact_query_string?: boolean
    logs?: { enabled?: boolean; invocation_logs?: boolean }
    traces?: { enabled?: boolean }
  }
}

describe('wrangler.jsonc: observability', () => {
  it('guarda los registros del código', () => {
    expect(config.observability?.enabled).toBe(true)
    expect(config.observability?.logs?.enabled).toBe(true)
  })

  it('sin registros por petición ni query string, para no guardar datos personales', () => {
    expect(config.observability?.logs?.invocation_logs).toBe(false)
    expect(config.observability?.redact_query_string).toBe(true)
    expect(config.observability?.traces?.enabled).toBe(false)
  })
})

// Límite de peticiones (docs/ARCHITECTURE.md §5.3): un Durable Object de este mismo Worker. En la cuenta Free
// solo existen los de SQLite, y un objeto ya desplegado no puede cambiar a SQLite después.
describe('wrangler.jsonc: límite de peticiones', () => {
  it('usa el Durable Object RateLimiter de este Worker', () => {
    expect(config.durable_objects?.bindings).toEqual([
      { name: 'RATE_LIMITER', class_name: 'RateLimiter' },
    ])
  })

  it('la clase se crea con almacenamiento SQLite (lo único disponible en la cuenta Free)', () => {
    const classes = config.migrations?.flatMap((migration) => migration.new_sqlite_classes ?? [])
    const kvClasses = config.migrations?.flatMap((migration) => migration.new_classes ?? [])
    expect(classes).toContain('RateLimiter')
    expect(kvClasses ?? []).not.toContain('RateLimiter')
  })

  it('ya no usa el binding de Rate Limiting, que no se aplicaba en la cuenta Free', () => {
    expect(config.ratelimits).toBeUndefined()
  })
})
