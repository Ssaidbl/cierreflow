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
