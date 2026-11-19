import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { evaluateObservability, parseJsonc } from '../../scripts/lib/worker-observability.mjs'

// El 2026-11-18 el Worker desplegado tenía observability = null aunque wrangler.jsonc lo encendía: wrangler
// deploy lo aplica en una petición aparte y, si falla, solo avisa de "tags". `pnpm deploy:worker` despliega y
// después comprueba en la API de Cloudflare (scripts/check-worker-observability.mjs) con esta lógica.
const root = resolve(import.meta.dirname, '../..')
const config = parseJsonc(readFileSync(resolve(root, 'wrangler.jsonc'), 'utf8')) as {
  observability: Parameters<typeof evaluateObservability>[1]
}
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>
}
const failing = (remote: Parameters<typeof evaluateObservability>[0]) =>
  evaluateObservability(remote, config.observability)
    .filter((check) => !check.ok)
    .map((check) => check.name)

describe('comprobación de observability del Worker desplegado', () => {
  it('pasa con lo que pide wrangler.jsonc', () => {
    expect(failing(config.observability)).toEqual([])
  })

  it('falla si observability nunca se aplicó (lo que pasó el 2026-11-18)', () => {
    expect(failing(null)).toEqual([
      'Observability encendido',
      'Logs encendidos',
      'Invocation logs apagados (sin IP, cabeceras ni URL)',
    ])
  })

  it('falla si se apagó desde el panel', () => {
    expect(failing({ enabled: false, logs: { enabled: false, invocation_logs: false } })).toEqual([
      'Observability encendido',
      'Logs encendidos',
    ])
  })

  it('falla si se encienden los invocation logs (guardarían IP, cabeceras y URL)', () => {
    expect(failing({ enabled: true, logs: { enabled: true, invocation_logs: true } })).toEqual([
      'Invocation logs apagados (sin IP, cabeceras ni URL)',
    ])
  })

  it('falla si se encienden los traces', () => {
    expect(
      failing({
        enabled: true,
        logs: { enabled: true, invocation_logs: false },
        traces: { enabled: true },
      }),
    ).toEqual(['Traces como en wrangler.jsonc'])
  })

  it('pnpm deploy:worker despliega y luego comprueba', () => {
    expect(pkg.scripts['deploy:worker']).toBe(
      'wrangler deploy && node scripts/check-worker-observability.mjs',
    )
    expect(pkg.scripts['check:worker-observability']).toBe(
      'node scripts/check-worker-observability.mjs',
    )
  })
})
